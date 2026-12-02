// src/member/MemberRotation.jsx
import { useState } from 'react'
import {
  Trophy, Users, Clock, History, Loader2, Smartphone, Copy, CheckCircle2, X, Send, AlertCircle, ArrowRight
} from 'lucide-react'
import { useMember } from '../context/MemberContext'
import { api } from '../lib/api'
import { toast } from 'sonner'

function fmt(n) {
  return 'KSh ' + Number(n || 0).toLocaleString('en-KE')
}

function matchesMe(candidateName, myName) {
  if (!candidateName || !myName) return false
  const a = candidateName.trim().toLowerCase()
  const b = myName.trim().toLowerCase()
  if (a === b) return true
  const [firstA, ...restA] = a.split(' ')
  const [firstB, ...restB] = b.split(' ')
  if (firstA !== firstB) return false
  if (!restA.length || !restB.length) return firstA === firstB
  return restA[0][0] === restB[0][0]
}

export default function MemberRotation() {
  const { profile, shared, isLoading, refetch } = useMember()
  const payout = shared?.payout

  const [showPayModal, setShowPayModal] = useState(false)
  const [showConfirmModal, setShowConfirmModal] = useState(false)
  const [mpesaName, setMpesaName] = useState('')
  const [mpesaCode, setMpesaCode] = useState('')
  const [sendingConfirm, setSendingConfirm] = useState(false)

  const order = payout?.order || []
  const cursor = payout?.cursor || 0
  const contributionPerMember = payout?.contributionPerMember ?? 0
  const history = payout?.history || []
  const settings = payout?.settings || {}
  const paidMembers = payout?.paidMembers || []
  const myContributions = payout?.myContributions || [] // New field from backend

  const cycleComplete = order.length > 0 && history.length >= order.length
  const currentMemberName = cycleComplete ? null : order[cursor % Math.max(order.length, 1)]
  const nextMemberName = cycleComplete ? null : order[(cursor + 1) % Math.max(order.length, 1)]

  const totalPayout = contributionPerMember * order.length
  const myName = profile?.name || ''
  const myIndex = order.findIndex((n) => matchesMe(n, myName))
  const isMyTurn = myIndex >= 0 && myIndex === cursor && !cycleComplete
  const hasPaid = paidMembers.includes(profile?.id)

  const copyToClipboard = (text) => {
    navigator.clipboard.writeText(text)
    toast.success('Copied to clipboard')
  }

  const submitConfirmation = async (e) => {
    e.preventDefault()
    if (!mpesaName.trim()) return toast.error('Enter the full name used on M-Pesa.')
    if (!mpesaCode.trim() || mpesaCode.length < 6) return toast.error('Enter a valid M-Pesa code.')

    setSendingConfirm(true)
    try {
      await api('/api/support/', {
        method: 'POST',
        body: {
          subject: `[PAYOUT CONTRIBUTION] ${fmt(contributionPerMember)} from ${profile.name}`,
          description: `Hello Admin,\n\nI have sent my merry-go-round contribution of ${fmt(contributionPerMember)} via M-Pesa.\n\n**Sender Name:** ${mpesaName}\n**M-Pesa Code:** ${mpesaCode.toUpperCase()}\n\nPlease verify this payment and mark me as paid for this cycle.`,
          category: 'billing',
          priority: 'high',
        },
      })
      toast.success('Confirmation sent! The admin will verify and update your status.')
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

  if (isLoading && !payout) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <Loader2 size={26} className="animate-spin text-forest" />
      </div>
    )
  }

  return (
    <div className="space-y-5 pb-10">
      <div>
        <h1 className="font-display text-xl font-bold text-navy">Payout Rotation</h1>
        <p className="mt-1 text-[0.86rem] text-ink-soft">
          Merry-go-round order · {fmt(contributionPerMember)} per member
        </p>
      </div>

      {/* Hero Card */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-navy via-[#0A2A3E] to-[#0A3D46] p-6 text-white shadow-lg">
        <div className="pointer-events-none absolute inset-0" style={{ background: 'radial-gradient(400px 250px at 95% -10%, rgba(16,185,129,0.35), transparent)' }} />
        <div className="relative grid gap-5 sm:grid-cols-2">
          <div>
            <div className="flex items-center gap-1.5 text-[0.68rem] font-bold uppercase tracking-widest text-emerald/80">
              <Trophy size={12} /> Receiving this cycle
            </div>
            <div className="mt-2 font-display text-2xl font-bold tracking-tight">
              {cycleComplete ? 'Cycle complete' : currentMemberName || 'Not configured'}
            </div>
            {!cycleComplete && totalPayout > 0 && (
              <div className="mt-1 font-mono text-lg text-gold">{fmt(totalPayout)}</div>
            )}
          </div>
          <div className="sm:border-l sm:border-white/15 sm:pl-5">
            <div className="flex items-center gap-1.5 text-[0.68rem] font-bold uppercase tracking-widest text-white/50">
              <ArrowRight size={12} /> Up next
            </div>
            <div className="mt-2 font-display text-2xl font-bold tracking-tight text-white/90">
              {cycleComplete ? '—' : nextMemberName || '—'}
            </div>
          </div>
        </div>
      </div>

      {/* Payment Status / Action */}
      {!cycleComplete && (
        <div className="rounded-2xl border border-line bg-white p-5 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="font-display text-sm font-bold text-navy">Your Contribution</h3>
              <p className="text-[0.8rem] text-ink-soft mt-0.5">
                {hasPaid ? 'You have already paid for this cycle.' : `Send ${fmt(contributionPerMember)} to participate.`}
              </p>
            </div>
            
            {hasPaid ? (
              <span className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald/10 px-4 py-2.5 text-[0.85rem] font-bold text-forest ring-1 ring-emerald/20">
                <CheckCircle2 size={16} /> Paid for this cycle
              </span>
            ) : (
              <button 
                onClick={() => setShowPayModal(true)}
                className="flex items-center justify-center gap-2 rounded-xl bg-forest px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-dark transition shadow-sm"
              >
                <Smartphone size={16} /> Pay {fmt(contributionPerMember)}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Roster */}
      {order.length > 0 && (
        <div className="rounded-2xl border border-line bg-white p-5 shadow-sm">
          <h3 className="mb-4 font-display text-sm font-semibold text-navy">Rotation roster</h3>
          <div className="space-y-2">
            {order.map((name, i) => {
              const done = i < cursor
              const isCurrent = i === cursor && !cycleComplete
              const isMe = matchesMe(name, myName)
              return (
                <div key={`${name}-${i}`} className={`flex items-center justify-between rounded-xl border px-4 py-3 ${isCurrent ? 'border-forest/40 bg-forest/5' : 'border-line'}`}>
                  <div className="flex items-center gap-3">
                    <span className={`grid h-8 w-8 place-items-center rounded-full font-mono text-[0.72rem] font-bold ${isCurrent ? 'bg-forest text-white' : done ? 'bg-emerald/10 text-forest' : 'bg-paper text-ink-soft'}`}>
                      {i + 1}
                    </span>
                    <div>
                      <div className="flex items-center gap-2 text-[0.88rem] font-medium text-navy">
                        {name}
                        {isMe && <span className="rounded-full bg-navy px-2 py-0.5 text-[0.6rem] font-bold uppercase tracking-wider text-white">You</span>}
                      </div>
                    </div>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-[0.62rem] font-bold uppercase ${isCurrent ? 'bg-forest text-white' : done ? 'bg-emerald/10 text-forest' : 'bg-paper text-ink-soft'}`}>
                    {isCurrent ? 'Current' : done ? '✓ Paid' : 'Pending'}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* My Payment History (New) */}
      <div className="rounded-2xl border border-line bg-white p-5 shadow-sm">
        <h3 className="mb-4 flex items-center gap-2 font-display text-sm font-semibold text-navy">
          <History size={14} className="text-ink-soft" /> My Payment History
        </h3>
        
        {myContributions.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line py-10 text-center">
            <Clock size={20} className="mx-auto text-ink-soft/60" />
            <p className="mt-2 text-sm text-ink-soft">You haven't made any rotation contributions yet.</p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden sm:block overflow-hidden rounded-xl border border-line">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line bg-paper/60 text-left text-[0.7rem] font-semibold uppercase tracking-wider text-ink-soft">
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-4 py-2.5">Cycle</th>
                    <th className="px-4 py-2.5">Amount</th>
                    <th className="px-4 py-2.5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {myContributions.map((h) => (
                    <tr key={h.id} className="border-b border-line last:border-none">
                      <td className="px-4 py-3 text-ink-soft">{new Date(h.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</td>
                      <td className="px-4 py-3 text-navy font-medium capitalize">{h.cycleLabel}</td>
                      <td className="px-4 py-3 font-mono text-navy">{fmt(h.amount)}</td>
                      <td className="px-4 py-3 text-right">
                        <span className="inline-block rounded-full bg-emerald/10 px-2.5 py-1 text-[0.65rem] font-bold uppercase text-forest">Paid</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="sm:hidden flex flex-col gap-3">
              {myContributions.map((h) => (
                <div key={h.id} className="rounded-xl border border-line bg-paper p-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[0.82rem] font-semibold text-navy capitalize">{h.cycleLabel}</span>
                    <span className="inline-block rounded-full bg-emerald/10 px-2 py-0.5 text-[0.6rem] font-bold uppercase text-forest">Paid</span>
                  </div>
                  <div className="flex items-center justify-between text-[0.75rem]">
                    <span className="text-ink-soft">{new Date(h.createdAt).toLocaleDateString('en-GB')}</span>
                    <span className="font-mono font-semibold text-navy">{fmt(h.amount)}</span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Payout history (Chama-wide) */}
      <div className="rounded-2xl border border-line bg-white p-5 shadow-sm">
        <h3 className="mb-4 flex items-center gap-2 font-display text-sm font-semibold text-navy">
          <Clock size={14} className="text-ink-soft" /> Chama Payout History
        </h3>
        {history.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line py-10 text-center">
            <Clock size={20} className="mx-auto text-ink-soft/60" />
            <p className="mt-2 text-sm text-ink-soft">No payouts have been released yet.</p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-line">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line bg-paper/60 text-left text-[0.7rem] font-semibold uppercase tracking-wider text-ink-soft">
                  <th className="px-4 py-2.5">Member</th>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h, i) => (
                  <tr key={i} className="border-b border-line last:border-none">
                    <td className="px-4 py-3 font-medium text-navy">
                      {h.member}
                      {matchesMe(h.member, myName) && <span className="ml-2 rounded-full bg-navy px-2 py-0.5 text-[0.6rem] font-bold uppercase tracking-wider text-white">You</span>}
                    </td>
                    <td className="px-4 py-3 text-ink-soft">{h.date}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-navy">{fmt(h.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL 1: Payment Instructions */}
      {showPayModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm" onClick={() => setShowPayModal(false)}>
          <div className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-line px-6 py-4">
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#00A651] text-white shadow-sm"><Smartphone size={20} /></span>
                <div>
                  <h3 className="font-display text-lg font-bold text-navy">Pay Contribution</h3>
                  <p className="text-[0.74rem] text-ink-soft">
                    {settings.method ? `Via M-Pesa ${settings.method.replace('_', ' ')}` : 'M-Pesa'}
                  </p>
                </div>
              </div>
              <button onClick={() => setShowPayModal(false)} className="rounded-lg p-1.5 text-ink-soft hover:bg-paper"><X size={18} /></button>
            </div>

            <div className="p-6">
              {!settings.configured ? (
                <div className="flex flex-col items-center justify-center py-6 text-center space-y-3">
                  <AlertCircle size={32} className="text-gold" />
                  <p className="text-sm font-semibold text-navy">Payment details not set</p>
                  <p className="text-[0.8rem] text-ink-soft">Your admin hasn't configured the M-Pesa details for the rotation yet. Please ask them to set it up in the Admin Dashboard.</p>
                </div>
              ) : (
                <div className="rounded-2xl bg-[#F8FAFC] p-5 border border-line shadow-inner space-y-4">
                  <div className="flex items-start gap-3">
                    <span className="grid h-6 w-6 flex-none place-items-center rounded-full bg-forest/10 text-[0.7rem] font-bold text-forest mt-0.5">1</span>
                    <div><p className="text-[0.86rem] font-semibold text-navy">Go to M-Pesa Menu</p><p className="text-[0.78rem] text-ink-soft">Select <b>Lipa na M-Pesa</b></p></div>
                  </div>
                  <div className="flex items-start gap-3">
                    <span className="grid h-6 w-6 flex-none place-items-center rounded-full bg-forest/10 text-[0.7rem] font-bold text-forest mt-0.5">2</span>
                    <div><p className="text-[0.86rem] font-semibold text-navy">{settings.method === 'send_money' ? 'Select Send Money' : settings.method === 'paybill' ? 'Select Pay Bill' : 'Select Buy Goods'}</p></div>
                  </div>
                  <div className="flex items-start gap-3">
                    <span className="grid h-6 w-6 flex-none place-items-center rounded-full bg-forest/10 text-[0.7rem] font-bold text-forest mt-0.5">3</span>
                    <div className="flex-1 space-y-2.5">
                      <p className="text-[0.86rem] font-semibold text-navy">Enter Payment Details</p>
                      <div className="flex items-center justify-between rounded-xl bg-white border border-line px-3 py-2.5">
                        <div><p className="text-[0.66rem] font-semibold uppercase tracking-widest text-ink-soft">{settings.method === 'send_money' ? 'Phone' : settings.method === 'paybill' ? 'Business Number' : 'Till Number'}</p><p className="font-mono text-base font-bold text-navy">{settings.number}</p></div>
                        <button onClick={() => copyToClipboard(settings.number)} className="rounded-lg bg-paper p-2 text-navy hover:bg-line"><Copy size={14} /></button>
                      </div>
                      {settings.method === 'paybill' && (
                        <div className="flex items-center justify-between rounded-xl bg-white border border-line px-3 py-2.5">
                          <div><p className="text-[0.66rem] font-semibold uppercase tracking-widest text-ink-soft">Account Number</p><p className="font-mono text-base font-bold text-navy">{settings.accountRef}</p></div>
                          <button onClick={() => copyToClipboard(settings.accountRef)} className="rounded-lg bg-paper p-2 text-navy hover:bg-line"><Copy size={14} /></button>
                        </div>
                      )}
                      <div className="flex items-center justify-between rounded-xl bg-white border border-line px-3 py-2.5">
                        <div><p className="text-[0.66rem] font-semibold uppercase tracking-widest text-ink-soft">Amount (KSh)</p><p className="font-mono text-base font-bold text-navy">{contributionPerMember.toLocaleString()}</p></div>
                        <button onClick={() => copyToClipboard(String(contributionPerMember))} className="rounded-lg bg-paper p-2 text-navy hover:bg-line"><Copy size={14} /></button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="border-t border-line bg-paper/50 px-6 py-4 flex gap-3">
              <button onClick={() => setShowPayModal(false)} className="flex-1 rounded-xl border border-line bg-white py-2.5 text-[0.84rem] font-semibold text-navy hover:border-navy transition">Cancel</button>
              {settings.configured && (
                <button onClick={() => setShowConfirmModal(true)} className="flex-1 rounded-xl bg-gradient-to-br from-forest to-emerald py-2.5 text-[0.84rem] font-semibold text-white shadow-sm hover:-translate-y-0.5 transition">I've Paid</button>
              )}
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
                  Enter your details so the admin can verify your payment.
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