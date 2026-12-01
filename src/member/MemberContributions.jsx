// src/member/MemberContributions.jsx
import { useState } from 'react'
import { Smartphone, Check, Clock, Info, Loader2, X, Send, Copy } from 'lucide-react'
import { useMember } from '../context/MemberContext'
import { api } from '../lib/api'
import { toast } from 'sonner'

function fmt(n) {
  return 'KSh ' + Math.round(Number(n) || 0).toLocaleString('en-KE')
}

function fmtDate(iso) {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleDateString('en-GB', {
      day: '2-digit', month: 'short', year: 'numeric',
    })
  } catch {
    return '—'
  }
}

const badge = {
  done: 'bg-emerald/10 text-forest ring-1 ring-emerald/20',
  pending: 'bg-gold/15 text-[#8A6417] ring-1 ring-gold/25',
  overdue: 'bg-red-50 text-red-600 ring-1 ring-red-100',
}
const label = { done: 'Paid', pending: 'Pending', overdue: 'Overdue' }

export default function MemberContributions() {
  const { chama, contributions, isLoading, refetch } = useMember()

  const [showPayModal, setShowPayModal] = useState(false)
  const [showConfirmModal, setShowConfirmModal] = useState(false)
  
  // Confirmation state
  const [mpesaCode, setMpesaCode] = useState('')
  const [mpesaName, setMpesaName] = useState('')
  const [sendingConfirm, setSendingConfirm] = useState(false)

  const expected = Number(chama?.monthly_contribution || 0)
  const paid = contributions.reduce((s, c) => s + Number(c.amount || 0), 0)
  const pct = expected ? Math.min(100, Math.round((paid / expected) * 100)) : 0
  const isPaid = expected > 0 && paid >= expected
  const balance = Math.max(0, expected - paid)

  const method = chama?.contribution_method || 'paybill'
  const number = chama?.contribution_number || '400200'
  const accountRef = chama?.contribution_account_ref || 'CHAMETU'

  const submitConfirmation = async (e) => {
    e.preventDefault()
    if (!mpesaName.trim()) {
      return toast.error('Enter the full name used on M-Pesa.')
    }
    if (!mpesaCode.trim() || mpesaCode.length < 6) {
      return toast.error('Enter a valid M-Pesa code (e.g. SJC4XYZ12A).')
    }

    setSendingConfirm(true)
    try {
      // We send this as a high-priority support ticket to the admins.
      await api('/api/support/', {
        method: 'POST',
        body: {
          subject: `[CONTRIBUTION] ${fmt(balance)} from ${chama.name}`,
          description: `Hello Admin,\n\nI have sent my contribution of ${fmt(balance)} via M-Pesa.\n\n**Sender Name:** ${mpesaName}\n**M-Pesa Code:** ${mpesaCode.toUpperCase()}\n\nPlease verify this payment and mark it as received on my account.`,
          category: 'billing',
          priority: 'high',
        },
      })
      toast.success('Confirmation sent! Your admin will verify and update your record.')
      setShowConfirmModal(false)
      setShowPayModal(false)
      setMpesaCode('')
      setMpesaName('')
      refetch()
    } catch (err) {
      toast.error(err.message || 'Failed to send confirmation.')
    } finally {
      setSendingConfirm(false)
    }
  }

  const copyToClipboard = (text) => {
    navigator.clipboard.writeText(text)
    toast.success('Copied to clipboard')
  }

  return (
    <div className="space-y-5 pb-10">
      <div>
        <h1 className="font-display text-xl font-bold text-navy">Contributions</h1>
        <p className="mt-1 text-[0.86rem] text-ink-soft">
          {chama?.name || 'Your chama'} / due on the {chama?.due_day || 30}th each month
        </p>
      </div>

      {/* Hero Card */}
      <div className="relative overflow-hidden rounded-3xl border border-line bg-white p-6 shadow-sm">
        <div className="pointer-events-none absolute -right-20 -top-20 h-52 w-52 rounded-full opacity-50" style={{ background: 'radial-gradient(circle, rgba(16,185,129,0.18), transparent 70%)' }} />
        
        <div className="relative flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-[0.7rem] font-semibold uppercase tracking-widest text-ink-soft">This month</div>
            <div className="mt-1.5 font-display font-mono text-3xl font-bold tracking-tight text-navy">{fmt(expected)}</div>
            <div className="mt-1 text-[0.78rem] text-ink-soft">{isPaid ? 'Fully settled' : `${fmt(paid)} paid so far`}</div>
          </div>
          <span className={`rounded-full px-3 py-1 text-[0.68rem] font-bold uppercase tracking-widest ${isPaid ? badge.done : badge.pending}`}>
            {isPaid ? label.done : label.pending}
          </span>
        </div>

        <div className="relative mt-5">
          <div className="h-2 overflow-hidden rounded-full bg-line">
            <div className="h-full rounded-full bg-gradient-to-r from-forest to-emerald transition-all" style={{ width: `${pct}%` }} />
          </div>
          <div className="mt-1.5 flex justify-between text-[0.7rem] text-ink-soft">
            <span>{pct}% complete</span>
            <span>Balance {fmt(balance)}</span>
          </div>
        </div>

        {!isPaid && expected > 0 ? (
          <button onClick={() => setShowPayModal(true)} className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-br from-forest to-emerald py-3.5 text-sm font-semibold text-white shadow-[0_8px_20px_rgba(11,122,90,0.25)] transition hover:-translate-y-0.5">
            <Smartphone size={15} /> Pay {fmt(balance)} via M-Pesa
          </button>
        ) : isPaid ? (
          <div className="mt-5 flex items-center justify-center gap-2 rounded-2xl bg-emerald/10 py-3.5 text-sm font-semibold text-forest ring-1 ring-emerald/20">
            <Check size={16} /> Paid for this month
          </div>
        ) : (
          <div className="mt-5 flex items-center justify-center rounded-2xl bg-paper py-3.5 text-sm text-ink-soft">No schedule configured</div>
        )}
      </div>

      <div className="rounded-2xl border border-line bg-white p-5 shadow-sm">
        <h3 className="mb-4 flex items-center gap-2 font-display text-sm font-semibold text-navy">
          <Clock size={14} className="text-ink-soft" /> Payment history
        </h3>

        {isLoading && contributions.length === 0 ? (
          <div className="py-10 text-center"><Loader2 className="mx-auto animate-spin text-forest" size={22} /></div>
        ) : contributions.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line py-10 text-center">
            <Clock size={20} className="mx-auto text-ink-soft/60" />
            <p className="mt-2 text-sm text-ink-soft">No payments recorded yet.</p>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {contributions.map((c) => (
              <div key={c.id} className="flex items-center justify-between rounded-xl border border-line bg-card p-4">
                <div>
                  <div className="text-[0.85rem] font-semibold text-navy">{fmt(c.amount)}</div>
                  <div className="text-[0.7rem] text-ink-soft">{fmtDate(c.created_at)} · Ref: {c.reference || '—'}</div>
                </div>
                <span className="inline-block rounded-full bg-emerald/10 px-2.5 py-1 text-[0.68rem] font-bold uppercase tracking-wide text-forest">Paid</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* MODAL 1: Instructions */}
      {showPayModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm" onClick={() => setShowPayModal(false)}>
          <div className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-line px-6 py-4">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#00A651] text-white shadow-sm"><Smartphone size={20} /></span>
                <div>
                  <h3 className="font-display text-lg font-bold text-navy">Pay Contribution</h3>
                  <p className="text-[0.74rem] text-ink-soft">Via M-Pesa {method.replace('_', ' ')}</p>
                </div>
              </div>
              <button onClick={() => setShowPayModal(false)} className="rounded-lg p-1.5 text-ink-soft hover:bg-paper"><X size={18} /></button>
            </div>

            <div className="p-6">
              <div className="rounded-2xl bg-[#F8FAFC] p-5 border border-line shadow-inner space-y-4">
                {/* Steps */}
                <div className="flex items-start gap-3">
                  <span className="grid h-6 w-6 flex-none place-items-center rounded-full bg-forest/10 text-[0.7rem] font-bold text-forest mt-0.5">1</span>
                  <div><p className="text-[0.86rem] font-semibold text-navy">Go to M-Pesa Menu</p><p className="text-[0.78rem] text-ink-soft">Select <b>Lipa na M-Pesa</b></p></div>
                </div>
                <div className="flex items-start gap-3">
                  <span className="grid h-6 w-6 flex-none place-items-center rounded-full bg-forest/10 text-[0.7rem] font-bold text-forest mt-0.5">2</span>
                  <div><p className="text-[0.86rem] font-semibold text-navy">{method === 'send_money' ? 'Select Send Money' : method === 'paybill' ? 'Select Pay Bill' : 'Select Buy Goods'}</p></div>
                </div>
                <div className="flex items-start gap-3">
                  <span className="grid h-6 w-6 flex-none place-items-center rounded-full bg-forest/10 text-[0.7rem] font-bold text-forest mt-0.5">3</span>
                  <div className="flex-1 space-y-2.5">
                    <p className="text-[0.86rem] font-semibold text-navy">Enter Payment Details</p>
                    <div className="flex items-center justify-between rounded-xl bg-white border border-line px-3 py-2.5">
                      <div><p className="text-[0.66rem] font-semibold uppercase tracking-widest text-ink-soft">{method === 'send_money' ? 'Phone' : method === 'paybill' ? 'Business Number' : 'Till Number'}</p><p className="font-mono text-base font-bold text-navy">{number}</p></div>
                      <button onClick={() => copyToClipboard(number)} className="rounded-lg bg-paper p-2 text-navy hover:bg-line"><Copy size={14} /></button>
                    </div>
                    {method === 'paybill' && (
                      <div className="flex items-center justify-between rounded-xl bg-white border border-line px-3 py-2.5">
                        <div><p className="text-[0.66rem] font-semibold uppercase tracking-widest text-ink-soft">Account Number</p><p className="font-mono text-base font-bold text-navy">{accountRef}</p></div>
                        <button onClick={() => copyToClipboard(accountRef)} className="rounded-lg bg-paper p-2 text-navy hover:bg-line"><Copy size={14} /></button>
                      </div>
                    )}
                    <div className="flex items-center justify-between rounded-xl bg-white border border-line px-3 py-2.5">
                      <div><p className="text-[0.66rem] font-semibold uppercase tracking-widest text-ink-soft">Amount (KSh)</p><p className="font-mono text-base font-bold text-navy">{balance.toLocaleString()}</p></div>
                      <button onClick={() => copyToClipboard(String(balance))} className="rounded-lg bg-paper p-2 text-navy hover:bg-line"><Copy size={14} /></button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="border-t border-line bg-paper/50 px-6 py-4 flex gap-3">
              <button onClick={() => setShowPayModal(false)} className="flex-1 rounded-xl border border-line bg-white py-2.5 text-[0.84rem] font-semibold text-navy hover:border-navy transition">Cancel</button>
              <button onClick={() => setShowConfirmModal(true)} className="flex-1 rounded-xl bg-gradient-to-br from-forest to-emerald py-2.5 text-[0.84rem] font-semibold text-white shadow-sm hover:-translate-y-0.5 transition">I've Paid</button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: Confirm Code & Name */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm" onClick={() => setShowConfirmModal(false)}>
          <div className="w-full max-w-sm overflow-hidden rounded-3xl bg-white shadow-2xl" onClick={e => e.stopPropagation()}>
            <form onSubmit={submitConfirmation}>
              <div className="flex items-center justify-between border-b border-line px-6 py-4">
                <div className="flex items-center gap-2"><Send size={18} className="text-forest" /><h3 className="font-display text-[1.05rem] font-bold text-navy">Confirm Payment</h3></div>
                <button type="button" onClick={() => setShowConfirmModal(false)} className="rounded-lg p-1.5 text-ink-soft hover:bg-paper"><X size={18} /></button>
              </div>
              
              <div className="p-6 space-y-4">
                <p className="text-[0.84rem] text-ink-soft">
                  Enter your details so the admin can verify and record your payment.
                </p>
                
                <label className="block">
                  <span className="mb-1.5 block text-[0.78rem] font-semibold text-navy">Full Name on M-Pesa</span>
                  <input 
                    value={mpesaName}
                    onChange={e => setMpesaName(e.target.value)}
                    placeholder="e.g. John Doe"
                    autoFocus
                    className="w-full rounded-xl border border-line px-4 py-3 text-sm text-navy outline-none focus:border-forest focus:ring-4 focus:ring-forest/10 transition"
                  />
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-[0.78rem] font-semibold text-navy">M-Pesa Confirmation Code</span>
                  <input 
                    value={mpesaCode}
                    onChange={e => setMpesaCode(e.target.value.toUpperCase())}
                    placeholder="e.g. SJC4XYZ12A"
                    className="w-full rounded-xl border border-line px-4 py-3 font-mono text-base uppercase tracking-widest text-navy outline-none focus:border-forest focus:ring-4 focus:ring-forest/10 transition"
                  />
                </label>
              </div>

              <div className="border-t border-line bg-paper/50 px-6 py-4 flex gap-3">
                <button type="button" onClick={() => setShowConfirmModal(false)} className="flex-1 rounded-xl border border-line bg-white py-2.5 text-[0.84rem] font-semibold text-navy hover:border-navy transition">Back</button>
                <button type="submit" disabled={sendingConfirm || !mpesaCode || !mpesaName} className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-forest py-2.5 text-[0.84rem] font-semibold text-white shadow-sm disabled:opacity-50 transition">
                  {sendingConfirm ? <Loader2 size={15} className="animate-spin" /> : 'Submit'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}