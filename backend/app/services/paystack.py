# app/services/paystack.py
import hashlib
import hmac
import logging
import re

import requests
from flask import current_app

logger = logging.getLogger(__name__)

DEFAULT_BASE_URL = 'https://api.paystack.co'
REQUEST_TIMEOUT = 30


class PaystackError(Exception):
    """Raised for any problem talking to Paystack. Message is safe to show users."""

    def __init__(self, message, status_code=None):
        super().__init__(message)
        self.status_code = status_code


def _secret():
    secret = current_app.config.get('PAYSTACK_SECRET_KEY')
    if not secret:
        raise PaystackError('Payments are not configured yet.')
    return secret


def _friendly(body):
    if isinstance(body, dict):
        data = body.get('data') if isinstance(body.get('data'), dict) else {}
        msg = (
            data.get('gateway_response')
            or data.get('display_text')
            or body.get('message')
        )
        if msg:
            return str(msg)[:200]
    return 'Payment provider error'


def _request(method, path, payload=None):
    cfg = current_app.config
    base = (cfg.get('PAYSTACK_BASE_URL') or DEFAULT_BASE_URL).rstrip('/')
    headers = {
        'Authorization': f'Bearer {_secret()}',
        'Content-Type': 'application/json',
    }
    try:
        resp = requests.request(
            method, f'{base}{path}', json=payload,
            headers=headers, timeout=REQUEST_TIMEOUT,
        )
    except requests.RequestException as exc:
        logger.error('Paystack request failed: %s', exc)
        raise PaystackError('Could not reach the payment provider. Please try again.')

    try:
        body = resp.json()
    except ValueError:
        body = {}

    if not resp.ok or not (isinstance(body, dict) and body.get('status')):
        logger.error('Paystack %s %s -> HTTP %s body=%r', method, path, resp.status_code, body)
        raise PaystackError(_friendly(body), status_code=resp.status_code)
    return body


def normalize_phone(raw):
    digits = re.sub(r'\D', '', raw or '')
    if digits.startswith('0') and len(digits) == 10:
        digits = '254' + digits[1:]
    elif len(digits) == 9 and digits[0] in '17':
        digits = '254' + digits
    if re.fullmatch(r'254[17]\d{8}', digits):
        return digits
    return None


# Paystack transaction/charge statuses -> the internal states billing_service uses
_STATE_MAP = {
    'success': 'COMPLETE',
    'failed': 'FAILED',
    'abandoned': 'FAILED',
    'reversed': 'FAILED',
    'processing': 'PROCESSING',
    'queued': 'PROCESSING',
    'pending': 'PENDING',
    'ongoing': 'PENDING',
    'pay_offline': 'PENDING',   # STK push sent, waiting for the customer's PIN
}


def map_state(raw):
    return _STATE_MAP.get(str(raw or '').strip().lower(), 'PENDING')


def _parse(data):
    data = data if isinstance(data, dict) else {}

    def _major(v):
        # Paystack amounts are in the smallest unit (KES 100 -> 10000)
        try:
            return float(v) / 100.0
        except (TypeError, ValueError):
            return None

    state = map_state(data.get('status'))
    amount = _major(data.get('amount'))
    reference = data.get('reference')

    return {
        # NOTE: kept as 'invoice_id' so billing_service/models need no changes.
        # With Paystack this holds the transaction reference (== our api_ref).
        'invoice_id': reference,
        'state': state,
        'api_ref': reference,
        'net_amount': amount,
        'value': amount,
        'failed_reason': (data.get('gateway_response') or data.get('message')) if state == 'FAILED' else None,
    }


def stk_push(phone, amount, api_ref, narrative, email):
    amt_subunit = int(round(float(amount) * 100))

    payload = {
        'email': email,
        'amount': amt_subunit,
        'currency': 'KES',
        'reference': api_ref,   # must be unique per charge
        'mobile_money': {
            'phone': f'+{phone}',   # Paystack wants the country code, e.g. +254712345678
            'provider': 'mpesa',
        },
        'metadata': {'narrative': narrative},
    }

    try:
        resp = _request('POST', '/charge', payload)
    except PaystackError as exc:
        logger.error('Paystack STK push failed: %s', exc)
        raise

    data = resp.get('data') or {}
    logger.info('Paystack charge response: %r', resp)   # remove once working
    parsed = _parse({**data, 'reference': data.get('reference') or api_ref})

    if parsed['state'] == 'FAILED':
        reason = data.get('gateway_response') or data.get('display_text') or resp.get('message')
        raise PaystackError(str(reason or 'Payment provider declined the request.')[:200])
    if not parsed['invoice_id']:
        logger.error('Paystack STK push returned no reference: %r', resp)
        raise PaystackError('Payment provider did not accept the request.')
    return parsed


def get_status(invoice_id):
    """`invoice_id` is the Paystack reference."""
    try:
        resp = _request('GET', f'/transaction/verify/{requests.utils.quote(str(invoice_id), safe="")}')
    except PaystackError as exc:
        if exc.status_code == 404:
            # Charge not registered on Paystack's side yet; treat as still pending
            return _parse({'reference': invoice_id, 'status': 'pending'})
        logger.warning('Paystack status check failed for %s: %s', invoice_id, exc)
        raise
    return _parse(resp.get('data'))


def verify_signature(raw_body, signature):
    """Paystack signs the raw webhook body with HMAC-SHA512 using your secret key."""
    secret = current_app.config.get('PAYSTACK_SECRET_KEY') or ''
    if not secret or not signature:
        return False
    expected = hmac.new(secret.encode('utf-8'), raw_body or b'', hashlib.sha512).hexdigest()
    return hmac.compare_digest(expected, str(signature))


# ---------------------------------------------------------------------
# Friendly failure messages
# ---------------------------------------------------------------------
_CANCEL_PATTERNS = [
    re.compile(r'cancel', re.I), re.compile(r'user\s+(did\s+)?not\s+(enter|complete)', re.I),
    re.compile(r'request\s+(was\s+)?cancell?ed', re.I), re.compile(r'transaction\s+(was\s+)?cancell?ed', re.I),
    re.compile(r'declined', re.I), re.compile(r'timed?\s*out|timeout', re.I),
    re.compile(r'no\s+response', re.I), re.compile(r'ds-?\d+.*cancel', re.I),
    re.compile(r'abandon', re.I),
    re.compile(r'\b1037\b'), re.compile(r'\b1032\b'),
]
_INSUFFICIENT_PATTERNS = [
    re.compile(r'insufficient', re.I), re.compile(r'balance', re.I),
    re.compile(r'not\s+enough', re.I), re.compile(r'low\s+funds', re.I),
]
_INVALID_PATTERNS = [
    re.compile(r'invalid\s+(phone|number|msisdn)', re.I), re.compile(r'wrong\s+number', re.I),
    re.compile(r'not\s+a\s+safaricom', re.I),
]


def friendly_failure_reason(raw, state=None):
    state = (state or '').upper()
    if state == 'EXPIRED':
        return ('We didn’t get a response from M-Pesa in time. No money was taken. Please try again.')

    text = str(raw or '').strip()
    if not text:
        return ('The payment was not completed and no money was taken. Please try again.')

    if any(p.search(text) for p in _CANCEL_PATTERNS):
        return ('You cancelled the M-Pesa request, so no money was taken. You can try again whenever you’re ready.')
    if any(p.search(text) for p in _INSUFFICIENT_PATTERNS):
        return ('M-Pesa reported insufficient funds, so the payment did not go through. Please top up and try again.')
    if any(p.search(text) for p in _INVALID_PATTERNS):
        return ('That phone number could not receive the M-Pesa request. Please check the number and try again.')

    return ('The payment was not completed and no money was taken. Please try again, or contact support@chametu.co.ke if it keeps failing.')


def send_stk_push(phone_number, amount, api_ref, name="Chama Member", email="support@chametu.co.ke"):
    """Legacy wrapper for the old function signature."""
    phone = normalize_phone(phone_number)
    if not phone:
        return {"status": "error", "message": "Enter a valid Safaricom number, e.g. 0712345678."}
    try:
        res = stk_push(
            phone=phone,
            amount=amount,
            api_ref=api_ref,
            narrative=name,
            email=email,
        )
        return {"status": "success", "data": res}
    except PaystackError as exc:
        return {"status": "error", "message": str(exc)}


# Old IntaSend method names -> Paystack checkout channels
_CHECKOUT_CHANNELS = {
    'CARD-PAYMENT': ['card'],
    'M-PESA': ['mobile_money'],
}


def generate_checkout_link(amount, api_ref, name="Chama Member", email="support@chametu.co.ke", method=None):
    """Create a hosted Paystack checkout page (card / M-Pesa) and return its URL.

    Returns {"status": "success", "url": ...} or {"status": "error", "message": ...}.
    `method` is optional: e.g. "CARD-PAYMENT" or "M-PESA". Leave None to show all options.
    """
    try:
        payload = {
            'email': email,
            'amount': int(round(float(amount) * 100)),
            'currency': 'KES',
            'reference': api_ref,   # must be unique per transaction
            'metadata': {
                'comment': name,
                'first_name': (name or 'Chama').split(' ')[0],
            },
        }
        redirect_url = current_app.config.get('PAYSTACK_REDIRECT_URL')
        if redirect_url:
            payload['callback_url'] = redirect_url
        channels = _CHECKOUT_CHANNELS.get(method)
        if channels:
            payload['channels'] = channels

        resp = _request('POST', '/transaction/initialize', payload)
    except PaystackError as exc:
        logger.error('Paystack checkout failed: %s', exc)
        return {"status": "error", "message": str(exc)}

    url = (resp.get('data') or {}).get('authorization_url')
    if not url:
        logger.error('Paystack checkout returned no url: %r', resp)
        return {"status": "error", "message": "Payment provider did not return a payment link."}
    return {"status": "success", "url": url}