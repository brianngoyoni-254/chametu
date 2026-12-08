// src/dashboard/admin/Payments.jsx
import { useEffect, useMemo, useState } from 'react'
import {
  Search, Smartphone, CheckCircle2, AlertCircle, RefreshCw, Loader2,
  Trophy, Check, Wallet, HandCoins,
} from 'lucide-react'
import { toast } from 'sonner'
import { useChama } from '../../context/ChamaContext'
import { api } from '../../lib/api'

const fmt = (n) => 'KSh ' + Number(n).toLocaleString('en-KE')

// Fuzzy match: any word overlap between sender name and a member's name
function findMatchingMember(senderName, members) {
  if (!senderName || senderName === 'Unknown') return null
  const senderWords = senderName.toLowerCase().split(/\s+/).filter(Boolean)

  for (const m of members) {
    const memberWords = m.name.toLowerCase().split(/\s+/).filter(Boolean)
    const hasOverlap = senderWords.some((sw) =>
      memberWords.some((mw) => mw === sw || mw.startsWith(sw) || sw.startsWith(mw))
    )
    if (hasOverlap) return m
  }
  return null
}

export default function Payments() {
  const { members, recordContribution, repayLoan, refetchMembers } = useChama()

  const [submissions, setSubmissions] = useState([])
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [busyId, setBusyId] = useState(null)
  const [selectedMember, setSelectedMember] = useState({})

  const refresh = async () => {
    setLoading(true)
    try {
      const data = await api('/api/support/')
      const pending = data.filter(
        (t) =>
          t.status === 'open' &&
          (t.subject.includes('[CONTRIBUTION]') ||
            t.subject.includes('[PAYOUT CONTRIBUTION]') ||
            t.subject.includes('[LOAN REPAYMENT]')),
      )

      const payments = pending.map((t) => {
        const desc = t.description || ''
        const amountMatch = desc.match(/KSh ([\d,]+)/)
        const codeMatch = desc.match(/\*\*M-Pesa Code:\*\* ([A-Z0-9]+)/)
        const nameMatch = desc.match(/\*\*Sender Name:\*\* (.*)/)
        const loanIdMatch = desc.match(/\*\*Loan ID:\*\* ([\w-]+)/)

        const isPayout = t.subject.includes('[PAYOUT CONTRIBUTION]')
        const isLoanRepayment = t.subject.includes('[LOAN REPAYMENT]')
        const isContribution = t.subject.includes('[CONTRIBUTION]') && !isPayout

        return {
          id: t.id,
          ticketId: t.id,
          name: nameMatch ? nameMatch[1].trim() : 'Unknown',
          code: codeMatch ? codeMatch[1] : '—',
          amount: amountMatch ? Number(amountMatch[1].replace(/,/g, '')) : 0,
          time: t.createdAt,
          isPayout,
          isLoanRepayment,
          isContribution,
          loanId: loanIdMatch ? loanIdMatch[1] : null,
        }
      })

      setSubmissions(payments)

      const suggestions = {}
      payments.forEach((p) => {
        const match = findMatchingMember(p.name, members)
        suggestions[p.id] = match?.id || ''
      })
      setSelectedMember(suggestions)
    } catch (err) {
      toast.error(err.message || 'Failed to load pending payments')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { refresh() }, [members.length])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return submissions
    return submissions.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.code.toLowerCase().includes(q) ||
        String(p.amount).includes(q),
    )
  }, [submissions, query])

  const totalPending = submissions.reduce((s, p) => s + Number(p.amount || 0), 0)

  const handleApprove = async (payment) => {
    const memberId = selectedMember[payment.id]
    if (!memberId) {
      toast.error('Select a member first')
      return
    }

    setBusyId(payment.id)
    try {
      if (payment.isLoanRepayment && payment.loanId) {
        // Repay the loan directly
        const res = await repayLoan(payment.loanId, payment.amount)
        if (!res.ok) throw new Error(res.message)
      } else {
        // Regular contribution or payout contribution
        const res = await recordContribution(memberId, payment.amount, 'mpesa', payment.code)
        if (!res.ok) throw new Error(res.message)
      }

      // Resolve ticket
      await api(`/api/support/${payment.ticketId}/status`, {
        method: 'PATCH',
        body: { status: 'resolved' },
      })

      const label = payment.isLoanRepayment
        ? 'Loan repayment'
        : payment.isPayout
        ? 'Payout payment'
        : 'Contribution'

      toast.success(`${label} of ${fmt(payment.amount)} confirmed!`)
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
              placeholder="Search name, code, or amount…"
              className="w-56 bg-transparent outline-none placeholder:text-ink-soft"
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
            <p className="text-navy font-semibold">
              {query ? 'No matches found' : 'All caught up'}
            </p>
            <p className="mt-1 text-sm text-ink-soft">
              {query ? `No payments match "${query}".` : 'No pending M-Pesa codes to verify.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-ink-soft">
                  <th className="py-3 px-2">Type</th>
                  <th className="py-3 px-2">Time</th>
                  <th className="py-3 px-2">Sender Name</th>
                  <th className="py-3 px-2">Amount</th>
                  <th className="py-3 px-2">M-Pesa Code</th>
                  <th className="py-3 px-2">Match to Member</th>
                  <th className="py-3 px-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((p) => {
                  const currentMemberId = selectedMember[p.id] || ''
                  const suggested = findMatchingMember(p.name, members)
                  const isAutoMatched = suggested && suggested.id === currentMemberId

                  return (
                    <tr key={p.id} className="border-b border-line last:border-none hover:bg-paper/50">
                      <td className="py-3 px-2">
                        {p.isLoanRepayment ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-blue-500/10 px-2 py-1 text-[0.62rem] font-bold uppercase tracking-wide text-blue-600">
                            <HandCoins size={9} /> Loan Repayment
                          </span>
                        ) : p.isPayout ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-gold/20 px-2 py-1 text-[0.62rem] font-bold uppercase tracking-wide text-[#8A6417]">
                            <Trophy size={9} /> Payout
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-forest/10 px-2 py-1 text-[0.62rem] font-bold uppercase tracking-wide text-forest">
                            <Wallet size={9} /> Contribution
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
                        <div className="flex items-center gap-1.5">
                          <select
                            value={currentMemberId}
                            onChange={(e) =>
                              setSelectedMember((prev) => ({
                                ...prev,
                                [p.id]: e.target.value,
                              }))
                            }
                            disabled={busyId === p.id || p.isLoanRepayment}
                            className="rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-semibold text-navy outline-none focus:border-forest disabled:opacity-60"
                          >
                            <option value="">Select member…</option>
                            {members.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.name}
                                {suggested && m.id === suggested.id ? ' ✓' : ''}
                              </option>
                            ))}
                          </select>
                          {isAutoMatched && (
                            <span
                              className="inline-flex items-center gap-1 rounded-full bg-emerald/10 px-2 py-0.5 text-[0.6rem] font-bold uppercase tracking-wide text-forest"
                              title="Auto-matched by sender name"
                            >
                              <Check size={9} /> Auto
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-2 text-right">
                        <button
                          onClick={() => handleApprove(p)}
                          disabled={busyId === p.id || (!currentMemberId && !p.isLoanRepayment)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-forest px-3.5 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-forest-dark disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {busyId === p.id ? (
                            <>
                              <Loader2 size={12} className="animate-spin" /> Verifying…
                            </>
                          ) : (
                            <>
                              <CheckCircle2 size={12} /> Verify
                            </>
                          )}
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}