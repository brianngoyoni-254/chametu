# app/services/billing_service.py
import hmac
import json
import logging
import secrets
import uuid
from datetime import datetime, timedelta

from flask import current_app
from sqlalchemy import or_
from sqlalchemy.exc import IntegrityError

from app import db
from app.models.billing import SubscriptionPayment
from app.models.chama import Chama, Member
from app.models.pending_signup import PendingSignup
from app.models.rewards import TierConfig
from app.models.settings import PlatformSettings
from app.models.user import User
from app.services import paystack, rewards_service, signup_service, trial_service
from app.services import notification_service as notif_svc
from app.services.paystack import friendly_failure_reason

logger = logging.getLogger(__name__)

DUPLICATE_WINDOW = timedelta(minutes=2)
EXPIRE_AFTER = timedelta(minutes=15)
STALE_PROCESSING_MINUTES = 3
OPEN_STATES = ('pending', 'processing')


def _gross_amount(res):
    if not isinstance(res, dict):
        return None
    for key in ('value', 'net_amount'):
        v = res.get(key)
        if v is not None:
            return v
    return None


def _fmt_ksh(n):
    return 'KSh ' + f'{int(round(float(n))):,}'


def tier_list_price(tier_name):
    cfg = TierConfig.query.get(tier_name) if tier_name else None
    if not cfg:
        raise ValueError(f'Unknown tier: {tier_name}')
    settings = PlatformSettings.query.first()
    prices = (settings.prices if settings and settings.prices else None) or {}
    try:
        return float(prices.get(tier_name) or cfg.price_ksh or 0)
    except (TypeError, ValueError):
        return float(cfg.price_ksh or 0)


def price_for(tier_name):
    list_price = tier_list_price(tier_name)
    if list_price <= 0:
        raise ValueError('This plan is not available for purchase right now.')

    charge = list_price
    override = (current_app.config.get('BILLING_PRICE_OVERRIDE_KSH') or '').strip()
    if override and current_app.config.get('FLASK_ENV') != 'production':
        try:
            o = float(override)
            if o >= 1:
                charge = o
                logger.warning('OVERRIDE ACTIVE: Charging %s instead of %s', o, list_price)
        except ValueError:
            pass
    return list_price, charge


def serialize(p):
    return {
        'id': p.id,
        'tier': p.tier,
        'amount': p.amount,
        'listPrice': p.list_price,
        'phone': p.phone,
        'status': p.status,
        'failedReason': p.failed_reason,
        'createdAt': p.created_at.isoformat() if p.created_at else None,
        'completedAt': p.completed_at.isoformat() if p.completed_at else None,
    }


def start_payment(chama_id, user_id, tier_name, phone_raw):
    phone = paystack.normalize_phone(phone_raw)
    if not phone:
        raise ValueError('Enter a valid Safaricom number, e.g. 0712345678.')

    list_price, charge = price_for(tier_name)
    sub = rewards_service.get_or_create_subscription(chama_id)
    current = rewards_service.tier_config(sub.base_tier)
    target = TierConfig.query.get(tier_name)

    if current and target.rank <= current.rank:
        raise ValueError(f'Your chama is already on {sub.base_tier} or higher.')

    recent = SubscriptionPayment.query.filter(
        SubscriptionPayment.chama_id == chama_id,
        SubscriptionPayment.tier == tier_name,
        SubscriptionPayment.status.in_(OPEN_STATES),
        SubscriptionPayment.created_at >= datetime.utcnow() - DUPLICATE_WINDOW,
    ).first()

    if recent:
        raise ValueError('A payment is already in progress. Check your phone.')

    user = User.query.get(user_id)
    prefix = current_app.config.get('BILLING_API_REF_PREFIX', 'CHMT')

    payment = SubscriptionPayment(
        chama_id=chama_id,
        user_id=user_id,
        tier=tier_name,
        amount=charge,
        list_price=list_price,
        phone=phone,
        status='pending',
        api_ref=f'{prefix}-{uuid.uuid4().hex[:16].upper()}',
    )
    db.session.add(payment)
    db.session.commit()

    try:
        res = paystack.stk_push(
            phone=phone,
            amount=charge,
            api_ref=payment.api_ref,
            narrative=f'Chametu {tier_name} plan',
            email=(user.email if user else 'support@chametu.co.ke'),
        )
    except paystack.PaystackError as exc:
        payment.status = 'failed'
        payment.failed_reason = str(exc)[:250]
        db.session.commit()
        raise ValueError(str(exc))

    # invoice_id column now holds the Paystack reference (same value as api_ref)
    payment.invoice_id = res['invoice_id']
    if res['state'] == 'PROCESSING':
        payment.status = 'processing'
    db.session.commit()

    logger.info('STK sent chama=%s tier=%s amount=%s ref=%s',
                chama_id, tier_name, charge, payment.api_ref)
    return payment


def _apply_state(payment_id, state, failed_reason=None, amount_seen=None, source='poll'):
    p = SubscriptionPayment.query.filter_by(id=payment_id).with_for_update().first()
    if not p: return None
    if p.status == 'complete': return p

    state = (state or '').upper()

    if state == 'COMPLETE':
        if amount_seen is not None and amount_seen + 0.01 < float(p.amount):
            p.status = 'review'
            p.failed_reason = f'Amount mismatch: expected {p.amount}, got {amount_seen}'
            db.session.commit()
            logger.error('AMOUNT MISMATCH payment=%s', p.id)
            return p

        p.status = 'complete'
        p.failed_reason = None
        p.completed_at = datetime.utcnow()

        sub = rewards_service.get_or_create_subscription(p.chama_id)
        sub.base_tier = p.tier
        sub.trial_expires_at = None
        chama = Chama.query.get(p.chama_id)
        if chama:
            chama.base_tier = p.tier

        try:
            trial_service.mark_paid(p.chama_id, p.tier)
        except Exception:
            logger.exception('trial mark_paid failed payment=%s', p.id)

        db.session.commit()

        try:
            from app.services import receipt_service
            receipt_service.issue_for_payment(p)
        except Exception:
            logger.exception('receipt issuance failed for payment=%s', p.id)

        logger.info('PAYMENT COMPLETE (%s) payment=%s chama=%s -> %s',
                    source, p.id, p.chama_id, p.tier)
        _after_success(p)
        return p

    if state == 'FAILED':
        p.status = 'failed'
        p.failed_reason = (failed_reason or 'Payment was cancelled or failed.')[:250]
        db.session.commit()
        logger.info('PAYMENT FAILED (%s) payment=%s reason=%s', source, p.id, p.failed_reason)
        return p

    if state == 'PROCESSING' and p.status == 'pending':
        p.status = 'processing'
        db.session.commit()
    return p


def _after_success(p):
    try:
        notif_svc.notify_chama_admins(
            chama_id=p.chama_id, type='success', event='payments',
            title=f'{p.tier} plan activated',
            body=f'Payment of {_fmt_ksh(p.amount)} received.',
            link='/dashboard/billing',
        )
    except Exception:
        logger.exception('notification failed')
    try:
        rewards_service.emit_event(p.chama_id, 'tier_upgraded', {'to': p.tier})
    except Exception:
        logger.exception('rewards event failed')


def refresh(payment):
    if payment.status not in OPEN_STATES or not payment.invoice_id:
        return payment
    try:
        res = paystack.get_status(payment.invoice_id)
    except paystack.PaystackError:
        return payment

    updated = _apply_state(
        payment.id, res['state'],
        friendly_failure_reason(res['failed_reason'], res['state']),
        amount_seen=_gross_amount(res),
        source='poll',
    ) or payment

    if updated.status in OPEN_STATES and updated.created_at < datetime.utcnow() - EXPIRE_AFTER:
        updated.status = 'expired'
        updated.failed_reason = 'Timed out waiting for M-Pesa.'
        db.session.commit()
    return updated


def reconcile_stale_payments():
    cutoff = datetime.utcnow() - timedelta(minutes=STALE_PROCESSING_MINUTES)
    stale = SubscriptionPayment.query.filter(
        SubscriptionPayment.status.in_(OPEN_STATES),
        SubscriptionPayment.created_at < cutoff,
        SubscriptionPayment.invoice_id.isnot(None),
    ).all()

    for p in stale:
        try:
            refresh(p)
        except Exception:
            logger.exception('reconcile: failed for payment %s', p.id)

    db.session.commit()
    return len(stale)


def _verify_with_gateway(invoice_id, payload):
    # `payload` is the (signature-verified) webhook `data` object
    state = paystack.map_state(payload.get('status'))
    failed_reason = payload.get('gateway_response')
    amount_seen = None
    try:
        res = paystack.get_status(invoice_id)
        if res['state'] != 'PENDING':
            state = res['state']
        failed_reason = res['failed_reason'] or failed_reason
        amount_seen = _gross_amount(res)
    except paystack.PaystackError:
        logger.warning('Could not verify webhook with Paystack; using payload')
        try:
            amount_seen = float(payload.get('amount')) / 100.0
        except (TypeError, ValueError):
            amount_seen = None
    return state, failed_reason, amount_seen


def handle_webhook(raw_body, signature):
    # Paystack signs the RAW body (HMAC-SHA512, x-paystack-signature header)
    if not paystack.verify_signature(raw_body, signature):
        logger.warning('Webhook rejected (bad/missing signature)')
        return 401, {'message': 'Invalid signature'}

    try:
        payload = json.loads((raw_body or b'').decode('utf-8') or '{}')
    except (ValueError, UnicodeDecodeError):
        return 400, {'message': 'Invalid payload'}

    # Only charge events matter here; acknowledge the rest so Paystack doesn't retry
    event = str(payload.get('event') or '')
    if not event.startswith('charge.'):
        return 200, {'ignored': True}

    data = payload.get('data') or {}
    api_ref = data.get('reference') or ''
    invoice_id = api_ref   # we send our api_ref as the Paystack reference
    prefix = current_app.config.get('BILLING_API_REF_PREFIX', 'CHMT')

    signup = None
    if api_ref.startswith(prefix + '-SU-'):
        signup = PendingSignup.query.filter_by(api_ref=api_ref).first()
    if not signup and invoice_id:
        signup = PendingSignup.query.filter_by(invoice_id=invoice_id).first()

    if signup:
        if signup.status == 'complete':
            return 200, {'ok': True}
        state, failed_reason, amount_seen = _verify_with_gateway(
            invoice_id or signup.invoice_id, data)
        if not signup.invoice_id and invoice_id:
            signup.invoice_id = invoice_id
            db.session.commit()
        _apply_signup_state(
            signup.id, state,
            friendly_failure_reason(failed_reason, state),
            amount_seen, source='webhook',
        )
        return 200, {'ok': True}

    payment = None
    if api_ref.startswith(prefix + '-'):
        payment = SubscriptionPayment.query.filter_by(api_ref=api_ref).first()
    if not payment and invoice_id:
        payment = SubscriptionPayment.query.filter_by(invoice_id=invoice_id).first()
    if not payment:
        return 200, {'ignored': True}

    if payment.status == 'complete':
        return 200, {'ok': True}

    state, failed_reason, amount_seen = _verify_with_gateway(
        invoice_id or payment.invoice_id, data)

    if not payment.invoice_id and invoice_id:
        payment.invoice_id = invoice_id
        db.session.commit()

    _apply_state(
        payment.id, state,
        friendly_failure_reason(failed_reason, state),
        amount_seen, source='webhook',
    )
    return 200, {'ok': True}


# ======================================================================
# PAY-FIRST SIGNUP
# ======================================================================
SIGNUP_MAX_ATTEMPTS_PER_HOUR = 5
SIGNUP_SESSION_WINDOW = timedelta(minutes=30)


def serialize_signup(ps):
    return {
        'id': ps.id,
        'tier': ps.tier,
        'amount': ps.amount,
        'listPrice': ps.list_price,
        'phone': ps.mpesa_phone,
        'status': ps.status,
        'failedReason': ps.failed_reason,
        'createdAt': ps.created_at.isoformat() if ps.created_at else None,
        'completedAt': ps.completed_at.isoformat() if ps.completed_at else None,
    }


def start_signup_payment(*, name, email, password, phone_raw, chama_name, tier_name):
    name = (name or '').strip()
    email = (email or '').lower().strip()
    phone_raw = (phone_raw or '').strip()
    chama_name = (chama_name or '').strip() or f"{name}'s Chama"

    if not name or not email or len(password or '') < 8:
        raise ValueError('Name, email and a password of at least 8 characters are required.')

    mpesa_phone = paystack.normalize_phone(phone_raw)
    if not mpesa_phone:
        raise ValueError('Enter a valid Safaricom number, e.g. 0712345678.')

    list_price, charge = price_for(tier_name)

    # REMOVED: The check for existing user. The service layer (create_chama_account) 
    # will handle reusing the existing user if they are not already a chairman.

    now = datetime.utcnow()
    in_progress = PendingSignup.query.filter(
        PendingSignup.status.in_(OPEN_STATES),
        PendingSignup.created_at >= now - EXPIRE_AFTER,
        or_(PendingSignup.email == email, PendingSignup.mpesa_phone == mpesa_phone),
    ).first()
    if in_progress:
        raise ValueError('A payment is already in progress. Check your phone.')

    attempts = PendingSignup.query.filter(
        PendingSignup.mpesa_phone == mpesa_phone,
        PendingSignup.invoice_id.isnot(None),
        PendingSignup.created_at >= now - timedelta(hours=1),
    ).count()
    if attempts >= SIGNUP_MAX_ATTEMPTS_PER_HOUR:
        raise ValueError('Too many payment attempts for this number. Please try again later.')

    prefix = current_app.config.get('BILLING_API_REF_PREFIX', 'CHMT')
    ps = PendingSignup(
        name=name,
        email=email,
        phone=phone_raw,
        mpesa_phone=mpesa_phone,
        password_hash=signup_service.hash_password(password),
        chama_name=chama_name,
        tier=tier_name,
        amount=charge,
        list_price=list_price,
        status='pending',
        api_ref=f'{prefix}-SU-{uuid.uuid4().hex[:16].upper()}',
        claim_token=secrets.token_urlsafe(32),
    )
    db.session.add(ps)
    db.session.commit()

    try:
        res = paystack.stk_push(
            phone=mpesa_phone,
            amount=charge,
            api_ref=ps.api_ref,
            narrative=f'Chametu {tier_name} plan',
            email=email,
        )
    except paystack.PaystackError as exc:
        ps.status = 'failed'
        ps.failed_reason = str(exc)[:250]
        db.session.commit()
        raise ValueError(str(exc))

    # invoice_id column now holds the Paystack reference (same value as api_ref)
    ps.invoice_id = res['invoice_id']
    if res['state'] == 'PROCESSING':
        ps.status = 'processing'
    db.session.commit()

    logger.info('signup STK sent tier=%s amount=%s ref=%s', tier_name, charge, ps.api_ref)
    return ps


def get_signup(signup_id, claim):
    ps = PendingSignup.query.filter_by(id=signup_id).first()
    if not ps or not hmac.compare_digest(str(ps.claim_token), str(claim or '')):
        return None
    return ps


def refresh_signup(ps):
    if ps.status == 'review':
        return _adopt_finished_signup(ps.id) or ps
    if ps.status not in OPEN_STATES or not ps.invoice_id:
        return ps
    try:
        res = paystack.get_status(ps.invoice_id)
    except paystack.PaystackError:
        return ps

    updated = _apply_signup_state(
        ps.id, res['state'],
        friendly_failure_reason(res['failed_reason'], res['state']),
        amount_seen=_gross_amount(res),
        source='poll',
    ) or ps

    if updated.status in OPEN_STATES and updated.created_at < datetime.utcnow() - EXPIRE_AFTER:
        updated.status = 'expired'
        updated.failed_reason = 'Timed out waiting for M-Pesa.'
        db.session.commit()
    return updated


def session_for_signup(ps):
    if ps.status != 'complete' or not ps.user_id or not ps.chama_id:
        return None
    if ps.completed_at and datetime.utcnow() - ps.completed_at > SIGNUP_SESSION_WINDOW:
        return None
    user = User.query.get(ps.user_id)
    chama = Chama.query.get(ps.chama_id)
    member = Member.query.filter_by(user_id=ps.user_id, chama_id=ps.chama_id).first()
    if not (user and chama and member):
        return None
    return signup_service.build_session(user, chama, member)


def _apply_signup_state(signup_id, state, failed_reason=None, amount_seen=None, source='poll'):
    ps = PendingSignup.query.filter_by(id=signup_id).with_for_update().first()
    if not ps: return None
    if ps.status == 'complete': return ps

    state = (state or '').upper()

    if state == 'COMPLETE':
        if amount_seen is not None and amount_seen + 0.01 < float(ps.amount):
            ps.status = 'review'
            ps.failed_reason = f'Amount mismatch: expected {ps.amount}, got {amount_seen}'
            db.session.commit()
            logger.error('SIGNUP AMOUNT MISMATCH signup=%s expected=%s got=%s',
                         ps.id, ps.amount, amount_seen)
            return ps
        return _finalize_signup(ps, source)

    if state == 'FAILED':
        ps.status = 'failed'
        ps.failed_reason = (failed_reason or 'Payment was cancelled or failed.')[:250]
        db.session.commit()
        return ps

    if state == 'PROCESSING' and ps.status == 'pending':
        ps.status = 'processing'
        db.session.commit()
    return ps


def _adopt_finished_signup(signup_id):
    ps = PendingSignup.query.filter_by(id=signup_id).populate_existing().first()
    if not ps:
        return None
    if ps.status == 'complete':
        return ps
    done = SubscriptionPayment.query.filter_by(api_ref=ps.api_ref).first()
    if not done:
        return None
    ps.status = 'complete'
    ps.failed_reason = None
    ps.user_id = ps.user_id or done.user_id
    ps.chama_id = ps.chama_id or done.chama_id
    ps.completed_at = ps.completed_at or done.completed_at or datetime.utcnow()
    db.session.commit()
    logger.info('SIGNUP already finalized by another worker signup=%s', signup_id)
    return ps


def _mark_signup_review(signup_id, reason):
    adopted = _adopt_finished_signup(signup_id)
    if adopted:
        return adopted
    logger.error('SIGNUP REVIEW signup=%s reason=%s', signup_id, reason)
    ps = PendingSignup.query.get(signup_id)
    if ps:
        ps.status = 'review'
        ps.failed_reason = reason[:250]
        db.session.commit()
    return ps


def _finalize_signup(ps, source):
    signup_id = ps.id

    # If the user already exists, we only reject if they are already a Chairman (handled in create_chama_account)
    # We no longer block just because they exist as a member.
    
    phone_taken = User.query.filter_by(phone=ps.phone).first() is not None
    try:
        user, chama, member = signup_service.create_chama_account(
            name=ps.name, email=ps.email,
            phone=None if phone_taken else ps.phone,
            member_phone=ps.phone,
            chama_name=ps.chama_name, tier=ps.tier,
            password_hash=ps.password_hash,
        )

        ps.status = 'complete'
        ps.failed_reason = None
        ps.user_id = user.id
        ps.chama_id = chama.id
        ps.completed_at = datetime.utcnow()

        db.session.add(SubscriptionPayment(
            chama_id=chama.id,
            user_id=user.id,
            tier=ps.tier,
            amount=ps.amount,
            list_price=ps.list_price,
            phone=ps.mpesa_phone,
            status='complete',
            api_ref=ps.api_ref,
            invoice_id=ps.invoice_id,
            created_at=ps.created_at,
            completed_at=ps.completed_at,
        ))

        sub = rewards_service.get_or_create_subscription(chama.id)
        sub.base_tier = ps.tier
        sub.trial_expires_at = None
        chama.base_tier = ps.tier
        db.session.commit()

        try:
            trial_service.mark_paid(chama.id, ps.tier)
        except Exception:
            logger.exception('trial mark_paid failed (paid signup) signup=%s', ps.id)

        try:
            from app.services import receipt_service
            receipt_service.issue_for_signup(ps)
        except Exception:
            logger.exception('receipt issuance failed for signup=%s', ps.id)

    except ValueError as e:
        # Catch the "Already a Chairman" error and mark review
        db.session.rollback()
        return _mark_signup_review(signup_id, str(e))
    except IntegrityError:
        db.session.rollback()
        return _mark_signup_review(signup_id, 'Account could not be created due to a database conflict.')

    logger.info('SIGNUP COMPLETE (%s) signup=%s chama=%s', source, signup_id, ps.chama_id)
    try:
        notif_svc.notify_chama_admins(
            chama_id=ps.chama_id, type='success', event='payments',
            title=f'{ps.tier} plan activated',
            body=f'Payment of {_fmt_ksh(ps.amount)} received. Welcome to Chametu!',
            link='/dashboard/billing',
        )
    except Exception:
        pass
    return ps


# ======================================================================
# TRIAL-FIRST SIGNUP (7-day free trial, no charge today)
# ======================================================================
def start_trial_signup(*, name, email, password, phone_raw, chama_name, tier_name):
    """
    Create the chama + chairman account immediately and start a 7-day trial.
    Returns {session, trial, chama}. No Paystack call.
    """
    name = (name or '').strip()
    email = (email or '').lower().strip()
    phone_raw = (phone_raw or '').strip()
    chama_name = (chama_name or '').strip() or f"{name}'s Chama"

    if not name or not email or len(password or '') < 8:
        raise ValueError('Name, email and a password of at least 8 characters are required.')

    mpesa_phone = paystack.normalize_phone(phone_raw)
    if not mpesa_phone:
        raise ValueError('Enter a valid Safaricom number, e.g. 0712345678.')

    if tier_name not in ('Starter', 'Growth', 'Business', 'Gold'):
        raise ValueError('Choose a valid plan.')

    price_for(tier_name)

    # REMOVED: The check for existing user. The service layer (create_chama_account) 
    # will handle reusing the existing user if they are not already a chairman.

    phone_taken = User.query.filter_by(phone=mpesa_phone).first() is not None

    try:
        user, chama, member = signup_service.create_chama_account(
            name=name,
            email=email,
            phone=None if phone_taken else mpesa_phone,
            member_phone=mpesa_phone,
            chama_name=chama_name,
            tier=tier_name,
            password=password,
        )
        db.session.commit()
    except ValueError as e:
        db.session.rollback()
        raise ValueError(str(e))
    except IntegrityError:
        db.session.rollback()
        raise ValueError('An account with that email already exists.')

    trial = trial_service.start_trial(chama.id, tier=tier_name)

    logger.info(
        'TRIAL SIGNUP created: chama=%s tier=%s ends=%s',
        chama.id, tier_name, trial.ends_at.isoformat(),
    )

    try:
        notif_svc.notify_chama_admins(
            chama_id=chama.id,
            type='success',
            event='billing',
            title='Your 7-day free trial has started',
            body=f'Welcome to Chametu, {name.split(" ")[0]}! Your {tier_name} plan is free for 7 days.',
            link='/dashboard',
        )
    except Exception:
        logger.exception('welcome notification failed chama=%s', chama.id)

    session = signup_service.build_session(user, chama, member)

    return {
        'session': session,
        'trial': trial_service.get_status(chama.id),
        'chama': {
            'id': chama.id,
            'name': chama.name,
            'code': chama.code,
            'tier': chama.base_tier,
        },
    }