// src/dashboard/admin/Payments.jsx
import { useEffect, useMemo, useState } from 'react'
import {
  Search, Smartphone, CheckCircle2, AlertCircle, RefreshCw, Loader2, Trophy
} from 'lucide-react'
import { toast } from 'sonner'
import { useChama } from '../../context/ChamaContext'
import { api } from '../../lib/api'

const fmt = (n) => 'KSh ' + Number(n).toLocaleString('en-KE')

export default function Payments() {
  const { members, recordContribution, refetchMembers } = useChama()

  const [submissions, setSubmissions] = useState([])
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [busyId, setBusyId] = useState(null)

  const refresh = async () => {
    setLoading(true)
    try {
      const data = await api('/api/support/')
      const pending = data.filter(
        (t) =>
          t.status === 'open' &&
          (t.subject.includes('[CONTRIBUTION]') || t.subject.includes('[PAYOUT CONTRIBUTION]')),
      )

      const payments = pending.map((t) => {
        const desc = t.description || ''
        const amountMatch = desc.match(/KSh ([\d,]+)/)
        const codeMatch = desc.match(/\*\*M-Pesa Code:\*\* ([A-Z0-9]+)/)
        const nameMatch = desc.match(/\*\*Sender Name:\*\* (.*)/)
        const isPayout = t.subject.includes('[PAYOUT CONTRIBUTION]')
        return {
          id: t.id,
          ticketId: t.id,
          name: nameMatch ? nameMatch[1].trim() : 'Unknown',
          code: codeMatch ? codeMatch[1] : '—',
          amount: amountMatch ? Number(amountMatch[1].replace(/,/g, '')) : 0,
          time: t.createdAt,
          isPayout,
        }
      })

      setSubmissions(payments)
    } catch (err) {
      toast.error(err.message || 'Failed to load pending payments')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { refresh() }, [])

  const filtered = useMemo(() => {
    if (!query) return submissions
    const q = query.toLowerCase()
    return submissions.filter(
      (p) => p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q),
    )
  }, [submissions, query])

  const totalPending = submissions.reduce((s, p) => s + Number(p.amount || 0), 0)

  const handleApprove = async (payment, memberId) => {
    if (!memberId) return
    setBusyId(payment.id)
    try {
      // Record the contribution for the member. Use a special period for payouts
      const period = payment.isPayout
        ? `payout-${new Date().toISOString().slice(0, 10)}`
        : null

      const res = await recordContribution(memberId, payment.amount, 'mpesa', payment.code)
      if (!res.ok) throw new Error(res.message)

      // Resolve the support ticket
      await api(`/api/support/${payment.ticketId}/status`, {
        method: 'PATCH',
        body: { status: 'resolved' },
      })

      toast.success(
        `${payment.isPayout ? 'Payout payment' : 'Contribution'} of ${fmt(payment.amount)} confirmed!`,
      )
      refresh()
      refetchMembers?.()
    } catch (err) {
      toast.error(err.message || 'Failed to approve payment.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-5 max-w-[1180px] mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-3.5">
        <div>
          <h1 className="font-display text-xl font-bold text-navy">Manual Payments</h1>
          <p className="mt-1 text-sm text-ink-soft">
            Verify M-Pesa codes submitted by members via Support Tickets.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={refresh}
            className="flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-2 text-sm font-semibold text-navy hover:border-forest"
          >
            <RefreshCw size={14} /> Refresh
          </button>
          <div className="flex items-center gap-2 rounded-lg border border-line bg-white px-3.5 py-2 text-sm text-ink-soft">
            <Search size={15} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name or code…"
              className="w-48 bg-transparent outline-none placeholder:text-ink-soft"
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3.5">
        <div className="rounded-xl border border-line bg-white p-4.5">
          <div className="text-xs text-ink-soft">Pending Verification</div>
          <div className="mt-2.5 font-display font-mono text-xl font-bold text-gold">
            {fmt(totalPending)}
          </div>
        </div>
        <div className="rounded-xl border border-line bg-white p-4.5">
          <div className="flex items-center gap-1.5 text-xs text-ink-soft">
            <AlertCircle size={14} className="text-gold" /> Total Codes Submitted
          </div>
          <div className="mt-2.5 font-display text-xl font-bold text-navy">
            {submissions.length}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-line bg-white p-5">
        {loading ? (
          <div className="py-12 text-center text-ink-soft">
            <Loader2 className="mx-auto animate-spin text-forest" size={22} />
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center">
            <CheckCircle2 size={32} className="mx-auto text-emerald/40 mb-3" />
            <p className="text-navy font-semibold">All caught up</p>
            <p className="mt-1 text-sm text-ink-soft">No pending M-Pesa codes to verify.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-ink-soft">
                  <th className="py-3 px-2">Type</th>
                  <th className="py-3 px-2">Time</th>
                  <th className="py-3 px-2">Sender Name</th>
                  <th className="py-3 px-2">Amount</th>
                  <th className="py-3 px-2">M-Pesa Code</th>
                  <th className="py-3 px-2">Match to Member</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((p) => (
                  <tr key={p.id} className="border-b border-line last:border-none hover:bg-paper/50">
                    <td className="py-3 px-2">
                      {p.isPayout ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-gold/20 px-2 py-1 text-[0.62rem] font-bold uppercase tracking-wide text-[#8A6417]">
                          <Trophy size={9} /> Payout
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-forest/10 px-2 py-1 text-[0.62rem] font-bold uppercase tracking-wide text-forest">
                          <CheckCircle2 size={9} /> Contribution
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-2 text-ink-soft whitespace-nowrap">
                      {p.time
                        ? new Date(p.time).toLocaleString('en-GB', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : '—'}
                    </td>
                    <td className="py-3 px-2">
                      <span className="flex items-center gap-1.5 font-medium text-navy">
                        <Smartphone size={13} className="text-ink-soft" />
                        {p.name}
                      </span>
                    </td>
                    <td className="py-3 px-2 font-mono font-semibold text-forest">
                      {fmt(p.amount)}
                    </td>
                    <td className="py-3 px-2 font-mono tracking-wider text-navy bg-paper/50 rounded">
                      {p.code}
                    </td>
                    <td className="py-3 px-2">
                      <div className="flex items-center gap-2">
                        <select
                          defaultValue=""
                          onChange={(e) => handleApprove(p, e.target.value)}
                          disabled={busyId === p.id}
                          className="rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-semibold text-navy outline-none focus:border-forest disabled:opacity-50"
                        >
                          <option value="" disabled>Select member…</option>
                          {members.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name}
                            </option>
                          ))}
                        </select>
                        {busyId === p.id && (
                          <Loader2 size={14} className="animate-spin text-forest" />
                        )}
                      </div>
                    </td>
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