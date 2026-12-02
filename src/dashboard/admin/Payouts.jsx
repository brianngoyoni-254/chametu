// src/dashboard/admin/Payouts.jsx
import { useState, useEffect, useMemo } from 'react'
import {
  Users, Trophy, Settings, CheckCircle2, Smartphone, Building, Send,
  Loader2, Save, Check, ArrowRight, AlertTriangle, Clock
} from 'lucide-react'
import { useChama } from '../../context/ChamaContext'
import { toast } from 'sonner'

function fmt(n) {
  return 'KSh ' + Number(n || 0).toLocaleString('en-KE')
}

export default function Payouts() {
  const { sharedData, members, recordPayout, updateChama, recordContribution } = useChama()

  const {
    order = [],
    cursor = 0,
    contributionPerMember = 0,
    history = [],
    settings = {},
    paidMembers = [],
  } = sharedData?.payout || {}

  const [isEditing, setIsEditing] = useState(!settings.configured)
  const [busy, setBusy] = useState(false)
  const [confirmRelease, setConfirmRelease] = useState(false)
  const [form, setForm] = useState({
    amount: contributionPerMember || 1000,
    frequency: settings.frequency || 'monthly',
    method: settings.method || 'paybill',
    number: settings.number || '',
    accountRef: settings.accountRef || '',
  })

  useEffect(() => {
    if (settings.configured && !isEditing) {
      setForm({
        amount: contributionPerMember,
        frequency: settings.frequency,
        method: settings.method,
        number: settings.number,
        accountRef: settings.accountRef,
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.configured, contributionPerMember])

  const currentMember = order[cursor % Math.max(order.length, 1)] || '—'
  const nextMember = order[(cursor + 1) % Math.max(order.length, 1)] || '—'
  const totalPayout = contributionPerMember * order.length
  const isCycleComplete = history.length >= order.length && order.length > 0

  const currentMemberObj = members.find((m) => m.name === currentMember)
  const isCurrentMemberPaid = currentMemberObj ? paidMembers.includes(currentMemberObj.id) : false
  const allPaid = order.length > 0 && paidMembers.length >= order.length
  const paidCount = paidMembers.length
  const targetCount = order.length

  // Amount expected from each member = contributionPerMember
  // Amount actually collected = contributionPerMember * paidMembers.length
  const totalCollected = contributionPerMember * paidCount
  const shortfall = totalPayout - totalCollected

  const handleSaveSettings = async () => {
    if (!form.amount || form.amount <= 0) return toast.error('Enter a valid amount')
    if (!form.number) return toast.error('Enter the M-Pesa number')

    setBusy(true)
    const res = await updateChama({
      payout_amount: form.amount,
      payout_frequency: form.frequency,
      payout_method: form.method,
      payout_number: form.number,
      payout_account_ref: form.accountRef,
    })
    setBusy(false)

    if (res.ok) {
      toast.success('Rotation rules updated successfully')
      setIsEditing(false)
    } else {
      toast.error(res.message)
    }
  }

  const togglePaid = async (memberId, name) => {
    if (!memberId) return
    if (paidMembers.includes(memberId)) {
      toast.error(`${name} is already marked as paid for this cycle.`)
      return
    }

    setBusy(true)
    const res = await recordContribution(
      memberId,
      contributionPerMember,
      'payout-cycle',
      `payout-cycle-${Date.now()}`
    )
    setBusy(false)

    if (res.ok) {
      toast.success(`${name} marked as paid`)
    } else {
      toast.error(res.message)
    }
  }

  const handleReleasePayout = async () => {
    if (!currentMemberObj) return toast.error('Recipient not found')

    // Warn if not everyone has paid
    if (!allPaid) {
      const shouldContinue = window.confirm(
        `Only ${paidCount} of ${targetCount} members have paid. ` +
        `The recipient will receive ${fmt(totalCollected)} instead of ${fmt(totalPayout)}. ` +
        `Release the payout anyway?`
      )
      if (!shouldContinue) return
    }

    setBusy(true)
    const today = new Date()
    const label = today.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

    const res = await recordPayout(
      currentMemberObj.user_id || currentMemberObj.id,
      totalCollected,
      label
    )
    setBusy(false)

    if (res.ok) {
      toast.success(`Payout of ${fmt(totalCollected)} released to ${currentMember}`)
      setConfirmRelease(false)
    } else {
      toast.error(res.message)
    }
  }

  if (isEditing) {
    return (
      <div className="max-w-[600px] mx-auto space-y-5">
        <div>
          <h1 className="font-display text-2xl font-bold text-navy">Merry-Go-Round Setup</h1>
          <p className="mt-1 text-sm text-ink-soft">
            Configure how the chama collects and distributes the payout.
          </p>
        </div>

        <div className="rounded-2xl border border-line bg-white p-6 shadow-sm space-y-5">
          <div>
            <label className="block text-sm font-semibold text-navy mb-1.5">
              Amount per member (KSh)
            </label>
            <input
              type="number"
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
              className="w-full rounded-xl border border-line px-3.5 py-2.5 text-sm outline-none focus:border-forest"
            />
          </div>

          <div>
            <label className="block text-sm font-semibold text-navy mb-1.5">Frequency</label>
            <select
              value={form.frequency}
              onChange={(e) => setForm({ ...form, frequency: e.target.value })}
              className="w-full rounded-xl border border-line px-3.5 py-2.5 text-sm outline-none focus:border-forest"
            >
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
            </select>
          </div>

          <div>
            <label className="block text-sm font-semibold text-navy mb-1.5">
              Payment Method
            </label>
            <div className="grid grid-cols-3 gap-2">
              {['send_money', 'paybill', 'till'].map((m) => (
                <button
                  key={m}
                  onClick={() => setForm({ ...form, method: m })}
                  className={`flex flex-col items-center justify-center gap-2 rounded-xl border p-3 text-xs font-semibold transition ${
                    form.method === m
                      ? 'border-forest bg-forest/5 text-forest'
                      : 'border-line text-ink-soft hover:bg-paper'
                  }`}
                >
                  {m === 'send_money' ? <Smartphone size={18} /> : m === 'paybill' ? <Building size={18} /> : <Send size={18} />}
                  {m.replace('_', ' ').toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-semibold text-navy mb-1.5">
                {form.method === 'send_money' ? 'Phone Number' : 'Business/Till Number'}
              </label>
              <input
                value={form.number}
                onChange={(e) => setForm({ ...form, number: e.target.value })}
                placeholder="e.g. 400200"
                className="w-full rounded-xl border border-line px-3.5 py-2.5 text-sm outline-none focus:border-forest"
              />
            </div>
            {form.method === 'paybill' && (
              <div>
                <label className="block text-sm font-semibold text-navy mb-1.5">Account Number</label>
                <input
                  value={form.accountRef}
                  onChange={(e) => setForm({ ...form, accountRef: e.target.value })}
                  placeholder="e.g. PAYOUT"
                  className="w-full rounded-xl border border-line px-3.5 py-2.5 text-sm outline-none focus:border-forest"
                />
              </div>
            )}
          </div>

          <button
            onClick={handleSaveSettings}
            disabled={busy}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-forest py-3 text-sm font-bold text-white transition hover:bg-forest-dark disabled:opacity-50"
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            Save Configuration
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-5 max-w-[1000px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-navy">Payout Rotation</h1>
          <p className="mt-1 text-sm text-ink-soft">
            Merry-go-round · {fmt(contributionPerMember)} per member · {form.frequency}
          </p>
        </div>
        <button
          onClick={() => setIsEditing(true)}
          className="flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-2 text-sm font-semibold text-navy hover:border-forest transition"
        >
          <Settings size={14} /> Edit Rules
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Active Cycle Card */}
        <div className="relative overflow-hidden rounded-2xl border border-line bg-gradient-to-br from-navy via-[#0A2A3E] to-[#0A3D46] p-6 text-white shadow-md">
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(300px 200px at 100% 0%, rgba(16,185,129,0.35), transparent)',
            }}
          />
          <div className="relative">
            <div className="flex items-center gap-1.5 text-[0.68rem] font-bold uppercase tracking-widest text-emerald/80">
              <Trophy size={12} /> Current Recipient
            </div>
            <div className="mt-2 font-display text-3xl font-bold">{currentMember}</div>
            <div className="mt-1 font-mono text-xl text-gold">{fmt(totalCollected)}</div>
            <div className="mt-1 text-[0.72rem] text-white/60">
              of {fmt(totalPayout)} expected
            </div>

            <div className="mt-6 flex gap-2">
              {!isCycleComplete ? (
                <button
                  onClick={handleReleasePayout}
                  disabled={busy || paidCount === 0}
                  className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-white text-navy px-4 py-2.5 text-sm font-bold disabled:opacity-50 transition hover:bg-white/90"
                >
                  {busy ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
                  {allPaid
                    ? `Release ${fmt(totalCollected)}`
                    : paidCount === 0
                    ? 'Waiting for payments'
                    : `Release ${fmt(totalCollected)} early`}
                </button>
              ) : (
                <div className="flex-1 rounded-xl bg-white/15 px-3 py-2.5 text-center text-sm font-semibold">
                  Cycle Complete
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Next Up Card */}
        <div className="rounded-2xl border border-line bg-white p-6 shadow-sm flex flex-col justify-center">
          <div className="flex items-center gap-1.5 text-[0.68rem] font-bold uppercase tracking-widest text-ink-soft">
            <Users size={12} /> Next Recipient
          </div>
          <div className="mt-2 font-display text-2xl font-bold text-navy">{nextMember}</div>
          <div className="mt-1 text-xs text-ink-soft">Due after the current rotation</div>
        </div>
      </div>

      {/* Info banner when not all paid */}
      {!allPaid && paidCount > 0 && (
        <div className="flex items-start gap-2.5 rounded-xl bg-amber-50 px-4 py-3 text-[0.82rem] text-[#8A6417] ring-1 ring-amber-200">
          <AlertTriangle size={15} className="mt-0.5 flex-none" />
          <div>
            <b>Not everyone has paid yet.</b> {paidCount} of {targetCount} members paid.
            You can still release the payout to {currentMember} — they will receive {fmt(totalCollected)}{' '}
            instead of {fmt(totalPayout)}. The rotation will advance to the next member.
          </div>
        </div>
      )}

      {/* Payment Collection Status */}
      <div className="rounded-2xl border border-line bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-display text-sm font-bold text-navy">
            Collection Status
          </h3>
          <span className="text-[0.72rem] font-semibold text-ink-soft">
            {paidCount} of {targetCount} paid · {fmt(totalCollected)} collected
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
          {order.map((name, i) => {
            const m = members.find((x) => x.name === name)
            const hasPaid = m ? paidMembers.includes(m.id) : false
            return (
              <div
                key={i}
                className={`flex items-center justify-between rounded-xl border p-3 ${
                  hasPaid ? 'border-emerald/30 bg-emerald/5' : 'border-line bg-paper'
                }`}
              >
                <div className="text-sm font-semibold text-navy truncate pr-2">{name}</div>
                <button
                  onClick={() => togglePaid(m?.id, name)}
                  disabled={hasPaid || busy}
                  className={`flex items-center gap-1 rounded-md px-2 py-1 text-[0.65rem] font-bold uppercase transition ${
                    hasPaid
                      ? 'bg-emerald text-white'
                      : 'bg-white text-ink-soft border border-line hover:border-forest hover:text-forest disabled:opacity-50'
                  }`}
                >
                  {hasPaid ? (
                    <>
                      <Check size={10} /> Paid
                    </>
                  ) : (
                    'Mark Paid'
                  )}
                </button>
              </div>
            )
          })}
        </div>
      </div>

      {/* Rotation History */}
      <div className="rounded-2xl border border-line bg-white p-5 shadow-sm">
        <h3 className="mb-4 flex items-center gap-2 font-display text-sm font-semibold text-navy">
          <Clock size={14} className="text-ink-soft" /> Rotation History
        </h3>
        {history.length === 0 ? (
          <p className="text-sm text-ink-soft">No payouts recorded yet.</p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-line">
            <table className="w-full text-sm">
              <thead className="bg-paper/60 border-b border-line text-left text-[0.7rem] uppercase text-ink-soft">
                <tr>
                  <th className="px-4 py-2">Member</th>
                  <th className="px-4 py-2">Date</th>
                  <th className="px-4 py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h, i) => (
                  <tr key={i} className="border-b border-line last:border-none">
                    <td className="px-4 py-3 font-medium text-navy">{h.member}</td>
                    <td className="px-4 py-3 text-ink-soft">{h.date}</td>
                    <td className="px-4 py-3 text-right font-mono">{fmt(h.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}