// src/dashboard/admin/Support.jsx
import { useEffect, useMemo, useState } from 'react'
import {
  LifeBuoy, Plus, MessageSquare, Clock, CheckCircle2, X, Send, Search,
  Loader2, Lock, Bell, Banknote, ShieldCheck, Trash2, CheckSquare,
  Square, Filter, AlertTriangle,
} from 'lucide-react'
import { toast } from 'sonner'
import { useChama } from '../../context/ChamaContext'
import { useAuth } from '../../context/AuthContext'
import { api } from '../../lib/api'
import { fmtDate, fmtRelative } from '../../lib/time'

const STATUS_META = {
  open: { label: 'Open', cls: 'bg-blue-100 text-blue-700' },
  pending: { label: 'Pending', cls: 'bg-amber-100 text-[#8A6417]' },
  resolved: { label: 'Resolved', cls: 'bg-emerald/15 text-forest' },
  closed: { label: 'Closed', cls: 'bg-line text-ink-soft' },
}
const PRIORITY_META = {
  low: 'bg-line text-ink-soft',
  normal: 'bg-blue-100 text-blue-700',
  high: 'bg-amber-100 text-[#8A6417]',
  urgent: 'bg-red-100 text-red-700',
}

const initials = (name) =>
  (name || '??').split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()

export default function Support() {
  const { chama, currentMember, members, recordContribution } = useChama()
  const { user } = useAuth()

  const [tickets, setTickets] = useState([])
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState(false)
  const [viewing, setViewing] = useState(null)
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')

  // Bulk selection
  const [selectedIds, setSelectedIds] = useState(new Set())
  const [selectMode, setSelectMode] = useState(false)

  // Confirm modal
  const [confirmAction, setConfirmAction] = useState(null)
  // confirmAction = { type: 'delete' | 'clear', count, ticketIds?, onConfirm }

  const refresh = async () => {
    try {
      const data = await api('/api/support/')
      setTickets(Array.isArray(data) ? data : [])
    } catch (err) {
      toast.error(err.message || 'Failed to load tickets')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const filtered = useMemo(() => {
    return tickets.filter((t) => {
      if (filter !== 'all' && t.status !== filter) return false
      if (!query) return true
      const q = query.toLowerCase()
      return (t.id + t.subject + t.description).toLowerCase().includes(q)
    })
  }, [tickets, filter, query])

  const counts = useMemo(() => ({
    all: tickets.length,
    open: tickets.filter((t) => t.status === 'open').length,
    pending: tickets.filter((t) => t.status === 'pending').length,
    resolved: tickets.filter((t) => t.status === 'resolved').length,
    closed: tickets.filter((t) => t.status === 'closed').length,
  }), [tickets])

  const totalUnread = useMemo(
    () => tickets.reduce((s, t) => s + (t.unreadCount || 0), 0),
    [tickets],
  )

  const submit = async ({ subject, description, category, priority }) => {
    try {
      await api('/api/support/', {
        method: 'POST',
        body: {
          subject, description, category, priority,
          requesterName: currentMember?.name || user?.name || 'Admin',
        },
      })
      toast.success('Ticket created')
      setOpen(false)
      await refresh()
    } catch (err) {
      toast.error(err.message)
    }
  }

  const openTicket = async (t) => {
    setViewing(t)
    if (t.unreadCount > 0) {
      try {
        await api(`/api/support/${t.id}/read`, { method: 'POST' })
        setTickets((prev) =>
          prev.map((x) => (x.id === t.id ? { ...x, unreadCount: 0 } : x)),
        )
      } catch { /* ignore */ }
    }
  }

  const addReply = async (ticket, body, internal = false) => {
    if (!body.trim()) return
    try {
      await api(`/api/support/${ticket.id}/messages`, {
        method: 'POST',
        body: { body: body.trim(), role: 'agent', internal },
      })
      toast.success(internal ? 'Internal note added' : 'Reply sent')
      await refresh()
      const fresh = await api(`/api/support/${ticket.id}`)
      setViewing(fresh)
    } catch (err) {
      toast.error(err.message)
    }
  }

  const changeStatus = async (ticket, status) => {
    try {
      await api(`/api/support/${ticket.id}/status`, {
        method: 'PATCH',
        body: { status },
      })
      toast.success(`Marked as ${status}`)
      await refresh()
      const fresh = await api(`/api/support/${ticket.id}`)
      setViewing(fresh)
    } catch (err) {
      toast.error(err.message)
    }
  }

  // ---- Deletion ----

  const deleteTicket = (ticket) => {
    setConfirmAction({
      type: 'delete',
      count: 1,
      ticketIds: [ticket.id],
      onConfirm: async () => {
        try {
          await api(`/api/support/${ticket.id}`, { method: 'DELETE' })
          toast.success('Ticket deleted')
          setTickets((prev) => prev.filter((t) => t.id !== ticket.id))
          setSelectedIds((prev) => {
            const next = new Set(prev)
            next.delete(ticket.id)
            return next
          })
        } catch (err) {
          toast.error(err.message || 'Failed to delete ticket')
        }
      },
    })
  }

  const deleteSelected = () => {
    if (selectedIds.size === 0) return
    setConfirmAction({
      type: 'delete',
      count: selectedIds.size,
      ticketIds: Array.from(selectedIds),
      onConfirm: async () => {
        let success = 0
        for (const id of selectedIds) {
          try {
            await api(`/api/support/${id}`, { method: 'DELETE' })
            success += 1
          } catch { /* skip */ }
        }
        toast.success(`Deleted ${success} ticket${success === 1 ? '' : 's'}`)
        setTickets((prev) => prev.filter((t) => !selectedIds.has(t.id)))
        setSelectedIds(new Set())
        setSelectMode(false)
      },
    })
  }

  const clearTickets = (scope) => {
    let toDelete = []
    if (scope === 'closed') toDelete = tickets.filter((t) => t.status === 'closed')
    else if (scope === 'resolved_closed') {
      toDelete = tickets.filter((t) => ['resolved', 'closed'].includes(t.status))
    } else if (scope === 'all') toDelete = tickets.slice()

    if (toDelete.length === 0) {
      toast.error('Nothing to clear for that filter.')
      return
    }

    setConfirmAction({
      type: 'clear',
      count: toDelete.length,
      ticketIds: toDelete.map((t) => t.id),
      onConfirm: async () => {
        let success = 0
        for (const t of toDelete) {
          try {
            await api(`/api/support/${t.id}`, { method: 'DELETE' })
            success += 1
          } catch { /* skip */ }
        }
        toast.success(`Cleared ${success} ticket${success === 1 ? '' : 's'}`)
        setTickets((prev) => prev.filter((t) => !toDelete.some((d) => d.id === t.id)))
        setSelectedIds(new Set())
        setSelectMode(false)
      },
    })
  }

  const toggleSelect = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleSelectAll = () => {
    if (selectedIds.size === filtered.length) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(filtered.map((t) => t.id)))
    }
  }

  return (
    <div className="mx-auto max-w-[1180px] space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3.5">
        <div>
          <h1 className="font-display text-2xl font-bold text-navy">Support & Payments</h1>
          <p className="mt-1 text-sm text-ink-soft">
            {chama?.name ? `Tickets from ${chama.name}` : 'All tickets'} — confirm M-Pesa payments and resolve issues.
            {totalUnread > 0 && (
              <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[0.7rem] font-bold text-red-700">
                <Bell size={10} /> {totalUnread} new
              </span>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {/* Clear dropdown */}
          <div className="relative group">
            <button className="flex items-center gap-1.5 rounded-xl border border-line bg-white px-3 py-2 text-sm font-semibold text-navy hover:border-forest transition">
              <Trash2 size={14} /> Clear
            </button>
            <div className="absolute right-0 top-full z-20 mt-1 hidden w-56 overflow-hidden rounded-xl border border-line bg-white shadow-lg group-hover:block">
              <button
                onClick={() => clearTickets('closed')}
                className="block w-full px-4 py-2.5 text-left text-[0.84rem] text-navy hover:bg-paper"
              >
                Clear closed ({counts.closed})
              </button>
              <button
                onClick={() => clearTickets('resolved_closed')}
                className="block w-full px-4 py-2.5 text-left text-[0.84rem] text-navy hover:bg-paper"
              >
                Clear resolved + closed ({counts.resolved + counts.closed})
              </button>
              <div className="h-px bg-line" />
              <button
                onClick={() => clearTickets('all')}
                className="block w-full px-4 py-2.5 text-left text-[0.84rem] font-semibold text-red-600 hover:bg-red-50"
              >
                Clear ALL ({counts.all})
              </button>
            </div>
          </div>

          <button
            onClick={() => { setSelectMode((v) => !v); setSelectedIds(new Set()) }}
            className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-semibold transition ${
              selectMode
                ? 'border-forest bg-forest/5 text-forest'
                : 'border-line bg-white text-navy hover:border-forest'
            }`}
          >
            <CheckSquare size={14} /> {selectMode ? 'Cancel select' : 'Select'}
          </button>

          <button
            onClick={() => setOpen(true)}
            className="flex items-center gap-1.5 rounded-xl bg-forest px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-forest-dark"
          >
            <Plus size={15} /> New ticket
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
        <Kpi label="Open" value={counts.open} tone="bg-blue-100 text-blue-700" Icon={LifeBuoy} />
        <Kpi label="Pending" value={counts.pending} tone="bg-amber-100 text-[#8A6417]" Icon={Clock} />
        <Kpi label="Resolved" value={counts.resolved} tone="bg-emerald/15 text-forest" Icon={CheckCircle2} />
        <Kpi label="Total" value={counts.all} tone="bg-line text-ink-soft" Icon={MessageSquare} />
      </div>

      {/* Bulk action bar */}
      {selectMode && selectedIds.size > 0 && (
        <div className="flex items-center justify-between rounded-xl border border-forest/30 bg-forest/[0.04] px-4 py-2.5">
          <span className="text-sm font-semibold text-navy">
            {selectedIds.size} ticket{selectedIds.size === 1 ? '' : 's'} selected
          </span>
          <button
            onClick={deleteSelected}
            className="flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700"
          >
            <Trash2 size={12} /> Delete selected
          </button>
        </div>
      )}

      <div className="rounded-2xl border border-line bg-white shadow-sm">
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
          {selectMode && (
            <button
              onClick={toggleSelectAll}
              className="rounded-lg p-1.5 text-ink-soft hover:bg-paper hover:text-navy"
              title={selectedIds.size === filtered.length ? 'Deselect all' : 'Select all'}
            >
              {selectedIds.size === filtered.length && filtered.length > 0 ? (
                <CheckSquare size={16} className="text-forest" />
              ) : (
                <Square size={16} />
              )}
            </button>
          )}
          <div className="flex flex-wrap gap-1.5">
            {[
              { key: 'all', label: 'All' },
              { key: 'open', label: 'Open' },
              { key: 'pending', label: 'Pending' },
              { key: 'resolved', label: 'Resolved' },
              { key: 'closed', label: 'Closed' },
            ].map((f) => (
              <button
                key={f.key}
                onClick={() => setFilter(f.key)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  filter === f.key
                    ? 'bg-navy text-white'
                    : 'bg-paper border border-line text-ink-soft hover:border-navy'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="ml-auto flex max-w-[240px] flex-1 items-center gap-2 rounded-xl border border-line px-3 py-2">
            <Search size={14} className="text-ink-soft" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search tickets…"
              className="w-full bg-transparent text-sm outline-none"
            />
          </div>
        </div>

        {loading ? (
          <div className="py-12 text-center">
            <Loader2 className="mx-auto animate-spin text-forest" size={24} />
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center text-ink-soft">
            <LifeBuoy size={26} className="mx-auto mb-2 opacity-40" />
            {tickets.length === 0 ? 'No tickets yet.' : 'No tickets match your filters.'}
          </div>
        ) : (
          <div className="divide-y divide-line">
            {filtered.map((t) => {
              const unread = t.unreadCount || 0
              const isPayment = t.subject.includes('[CONTRIBUTION]') || t.subject.includes('[PAYOUT CONTRIBUTION]') || t.subject.includes('[LOAN REPAYMENT]')
              const isSelected = selectedIds.has(t.id)
              return (
                <div
                  key={t.id}
                  className={`group flex w-full items-start gap-3 p-4 text-left transition ${isSelected ? 'bg-forest/[0.04]' : 'hover:bg-forest/[0.03]'}`}
                >
                  {selectMode && (
                    <button
                      onClick={() => toggleSelect(t.id)}
                      className="mt-1 rounded p-0.5 text-ink-soft hover:text-forest"
                    >
                      {isSelected ? (
                        <CheckSquare size={16} className="text-forest" />
                      ) : (
                        <Square size={16} />
                      )}
                    </button>
                  )}
                  <button
                    onClick={() => openTicket(t)}
                    className="flex flex-1 items-start gap-3 min-w-0"
                  >
                    <span className={`relative grid h-9 w-9 shrink-0 place-items-center rounded-lg ${isPayment ? 'bg-emerald/10 text-emerald' : 'bg-forest/10 text-forest'}`}>
                      {isPayment ? <Banknote size={15} /> : <LifeBuoy size={15} />}
                      {unread > 0 && (
                        <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-red-600 px-1 text-[0.58rem] font-bold text-white">
                          {unread > 9 ? '9+' : unread}
                        </span>
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[0.7rem] text-ink-soft">{t.id.slice(0, 8)}</span>
                        <span className={`rounded-md px-2 py-0.5 text-[0.66rem] font-bold ${STATUS_META[t.status].cls}`}>
                          {STATUS_META[t.status].label}
                        </span>
                        <span className={`rounded-md px-2 py-0.5 text-[0.66rem] font-bold ${PRIORITY_META[t.priority]}`}>
                          {t.priority}
                        </span>
                        {isPayment && (
                          <span className="rounded-md bg-emerald text-white px-2 py-0.5 text-[0.6rem] font-bold uppercase tracking-wide">
                            Verify Payment
                          </span>
                        )}
                      </div>
                      <p className={`mt-1 truncate text-navy ${unread > 0 ? 'font-bold' : 'font-semibold'}`}>
                        {t.subject}
                      </p>
                      <p className="mt-0.5 truncate text-[0.76rem] text-ink-soft">{t.description}</p>
                      <p className="mt-1 text-[0.7rem] text-ink-soft">
                        {t.requester ? `${t.requester} · ` : ''}Updated {fmtRelative(t.updatedAt)}
                      </p>
                    </div>
                  </button>
                  <button
                    onClick={() => deleteTicket(t)}
                    className="rounded-lg p-1.5 text-ink-soft opacity-0 transition hover:bg-red-50 hover:text-red-600 group-hover:opacity-100"
                    title="Delete ticket"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {open && (
        <NewTicketModal
          onClose={() => setOpen(false)}
          onSubmit={submit}
          requesterName={currentMember?.name || user?.name || 'Admin'}
        />
      )}
      {viewing && (
        <TicketModal
          ticket={viewing}
          members={members}
          recordContribution={recordContribution}
          onClose={() => setViewing(null)}
          onReply={addReply}
          onStatus={changeStatus}
          onRefresh={refresh}
        />
      )}
      {confirmAction && (
        <ConfirmDialog
          action={confirmAction}
          onClose={() => setConfirmAction(null)}
        />
      )}
    </div>
  )
}

function Kpi({ label, value, tone, Icon }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-4">
      <div className="flex items-center justify-between">
        <span className="text-xs text-ink-soft">{label}</span>
        <span className={`grid h-7 w-7 place-items-center rounded-lg ${tone}`}>
          <Icon size={13} />
        </span>
      </div>
      <div className="mt-2 font-display text-xl font-bold text-navy">{value}</div>
    </div>
  )
}

function ConfirmDialog({ action, onClose }) {
  const [busy, setBusy] = useState(false)

  const handleConfirm = async () => {
    setBusy(true)
    await action.onConfirm()
    setBusy(false)
    onClose()
  }

  const isDeleteAll = action.type === 'clear'
  const title = isDeleteAll
    ? `Clear ${action.count} ticket${action.count === 1 ? '' : 's'}?`
    : `Delete ticket${action.count === 1 ? '' : 's'}?`
  const body = isDeleteAll
    ? `This will permanently delete ${action.count} ticket${action.count === 1 ? '' : 's'} from your chama. This action cannot be undone.`
    : `This ticket will be permanently removed. This action cannot be undone.`

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-sm overflow-hidden rounded-2xl border border-line bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-3 p-5">
          <span className="grid h-10 w-10 flex-none place-items-center rounded-xl bg-red-50 text-red-600">
            <AlertTriangle size={20} />
          </span>
          <div>
            <h3 className="font-display font-bold text-navy">{title}</h3>
            <p className="mt-1 text-[0.84rem] leading-relaxed text-ink-soft">{body}</p>
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-line bg-paper/40 px-5 py-3.5">
          <button
            onClick={onClose}
            disabled={busy}
            className="rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-navy hover:border-navy disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={handleConfirm}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
          >
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
            {busy ? 'Deleting…' : 'Delete'}
          </button>
        </div>
      </div>
    </div>
  )
}

function NewTicketModal({ onClose, onSubmit, requesterName }) {
  const [subject, setSubject] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState('technical')
  const [priority, setPriority] = useState('normal')

  const submit = (e) => {
    e.preventDefault()
    if (!subject.trim() || !description.trim()) {
      return toast.error('Fill in subject and description')
    }
    onSubmit({ subject: subject.trim(), description: description.trim(), category, priority })
  }

  const inputCls =
    'w-full rounded-xl border border-line px-3.5 py-2.5 text-sm text-navy outline-none focus:border-forest transition'

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 backdrop-blur-sm sm:items-center" onClick={onClose}>
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-line bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div className="flex items-center gap-2">
            <LifeBuoy className="text-forest" size={18} />
            <h3 className="font-display font-semibold text-navy">Raise a support ticket</h3>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-ink-soft hover:bg-paper">
            <X size={16} />
          </button>
        </div>
        <form onSubmit={submit} className="space-y-3 p-5">
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-navy">Subject</span>
            <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Brief summary" className={inputCls} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-navy">Description</span>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={4} placeholder="Steps, error messages…" className={inputCls} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-navy">Category</span>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
                <option value="technical">Technical issue</option>
                <option value="billing">Billing & payments</option>
                <option value="account">Account access</option>
                <option value="feature">Feature request</option>
                <option value="other">Other</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-navy">Priority</span>
              <select value={priority} onChange={(e) => setPriority(e.target.value)} className={inputCls}>
                <option value="low">Low</option>
                <option value="normal">Normal</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="rounded-xl px-4 py-2 text-sm font-semibold text-ink-soft hover:text-navy">
              Cancel
            </button>
            <button type="submit" className="inline-flex items-center gap-1.5 rounded-xl bg-forest px-4 py-2 text-sm font-semibold text-white hover:bg-forest-dark">
              <Send size={13} /> Submit
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function TicketModal({ ticket, members, recordContribution, onClose, onReply, onStatus, onRefresh }) {
  const [reply, setReply] = useState('')
  const [isInternal, setIsInternal] = useState(false)
  const [approving, setApproving] = useState(false)
  const isPayment = ticket.subject.includes('[CONTRIBUTION]') || ticket.subject.includes('[PAYOUT CONTRIBUTION]') || ticket.subject.includes('[LOAN REPAYMENT]')
  const [selectedMemberId, setSelectedMemberId] = useState('')

  const payDetails = useMemo(() => {
    if (!isPayment) return null
    const desc = ticket.description || ''
    const amountMatch = desc.match(/KSh ([\d,]+)/)
    const codeMatch = desc.match(/\*\*M-Pesa Code:\*\* ([A-Z0-9]+)/)
    const nameMatch = desc.match(/\*\*Sender Name:\*\* (.*)/)
    return {
      amount: amountMatch ? Number(amountMatch[1].replace(/,/g, '')) : 0,
      code: codeMatch ? codeMatch[1] : '—',
      name: nameMatch ? nameMatch[1].trim() : '—',
    }
  }, [isPayment, ticket.description])

  useEffect(() => {
    if (payDetails?.name && members) {
      const match = members.find(m => m.name.toLowerCase().includes(payDetails.name.toLowerCase()))
      if (match) setSelectedMemberId(match.id)
    }
  }, [payDetails, members])

  const submit = (e) => {
    e.preventDefault()
    if (!reply.trim()) return
    onReply(ticket, reply, isInternal)
    setReply('')
    setIsInternal(false)
  }

  const handleApprovePayment = async () => {
    if (!selectedMemberId) return toast.error('Please select the member to credit.')
    if (!payDetails?.amount) return toast.error('Could not parse amount.')

    setApproving(true)
    const res = await recordContribution(selectedMemberId, payDetails.amount, 'mpesa', payDetails.code)
    if (res.ok) {
      await onStatus(ticket, 'resolved')
      toast.success('Payment confirmed and member credited!')
      onClose()
      onRefresh()
    } else {
      toast.error(res.message || 'Failed to record contribution.')
      setApproving(false)
    }
  }

  const inputCls = 'w-full rounded-xl border border-line px-3 py-2 text-sm text-navy outline-none focus:border-forest'
  const statusOptions = ['open', 'pending', 'resolved', 'closed']

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 backdrop-blur-sm sm:items-center" onClick={onClose}>
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between border-b border-line px-5 py-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[0.7rem] text-ink-soft">{ticket.id.slice(0, 8)}</span>
              <span className={`rounded-md px-2 py-0.5 text-[0.66rem] font-bold ${STATUS_META[ticket.status].cls}`}>
                {STATUS_META[ticket.status].label}
              </span>
              <span className={`rounded-md px-2 py-0.5 text-[0.66rem] font-bold ${PRIORITY_META[ticket.priority]}`}>
                {ticket.priority}
              </span>
            </div>
            <h3 className="mt-1 truncate font-display font-semibold text-navy">{ticket.subject}</h3>
          </div>
          <button onClick={onClose} className="ml-3 rounded-lg p-1.5 text-ink-soft hover:bg-paper">
            <X size={16} />
          </button>
        </div>

        {isPayment && (
          <div className="border-b border-line bg-emerald/[0.04] p-5">
            <div className="flex items-center gap-3 mb-4">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald text-white">
                <ShieldCheck size={20} />
              </span>
              <div>
                <h4 className="font-display font-bold text-navy">Verify Payment</h4>
                <p className="text-[0.8rem] text-ink-soft">Match this M-Pesa payment to a member.</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 mb-4 rounded-xl border border-line bg-white p-3">
              <div>
                <p className="text-[0.65rem] font-bold uppercase tracking-wider text-ink-soft">Amount</p>
                <p className="font-mono text-lg font-bold text-navy">KSh {payDetails?.amount.toLocaleString()}</p>
              </div>
              <div>
                <p className="text-[0.65rem] font-bold uppercase tracking-wider text-ink-soft">Code</p>
                <p className="font-mono text-lg font-bold text-navy tracking-wider">{payDetails?.code}</p>
              </div>
              <div className="col-span-2 border-t border-line pt-2">
                <p className="text-[0.65rem] font-bold uppercase tracking-wider text-ink-soft">Sender Name on M-Pesa</p>
                <p className="text-sm font-semibold text-navy">{payDetails?.name}</p>
              </div>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <label className="flex-1">
                <span className="mb-1.5 block text-[0.72rem] font-semibold text-ink-soft">Select Member to Credit</span>
                <select
                  value={selectedMemberId}
                  onChange={(e) => setSelectedMemberId(e.target.value)}
                  className="w-full rounded-xl border border-line px-3 py-2.5 text-sm font-semibold text-navy outline-none focus:border-forest"
                >
                  <option value="">Select member…</option>
                  {members.map(m => (
                    <option key={m.id} value={m.id}>{m.name}</option>
                  ))}
                </select>
              </label>
              <button
                onClick={handleApprovePayment}
                disabled={approving || !selectedMemberId}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-forest px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-forest-dark disabled:opacity-50"
              >
                {approving ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
                Confirm Received
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-paper/40 px-5 py-2.5">
          <span className="text-[0.72rem] font-semibold text-ink-soft">Status:</span>
          {statusOptions.map((s) => (
            <button
              key={s}
              onClick={() => onStatus(ticket, s)}
              disabled={ticket.status === s}
              className={`rounded-full px-2.5 py-1 text-[0.7rem] font-bold uppercase tracking-wide transition ${
                ticket.status === s
                  ? STATUS_META[s].cls
                  : 'bg-white text-ink-soft border border-line hover:border-navy'
              }`}
            >
              {STATUS_META[s].label}
            </button>
          ))}
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto p-4">
          {ticket.messages.map((m) => {
            const isAgent = m.role === 'agent'
            const internal = m.internal
            return (
              <div
                key={m.id}
                className={`rounded-xl border p-3 ${
                  internal
                    ? 'border-amber-500/30 bg-amber-500/5'
                    : isAgent
                    ? 'border-line bg-white'
                    : 'border-line bg-paper/60'
                }`}
              >
                <div className="mb-1 flex flex-wrap items-center gap-2 text-[0.72rem]">
                  <span className="grid h-6 w-6 place-items-center rounded bg-navy/10 text-[0.6rem] font-bold text-navy">
                    {initials(m.author)}
                  </span>
                  <span className="font-semibold text-navy">{m.author}</span>
                  <span className={`rounded px-1.5 py-0.5 text-[0.6rem] font-bold uppercase ${
                    isAgent ? 'bg-forest/10 text-forest' : 'bg-blue-100 text-blue-700'
                  }`}>
                    {isAgent ? 'Agent' : 'Requester'}
                  </span>
                  {internal && (
                    <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[0.6rem] font-bold uppercase text-[#8A6417]">
                      <Lock size={9} /> Internal
                    </span>
                  )}
                  <span className="ml-auto text-ink-soft">{fmtDate(m.at)}</span>
                </div>
                <p className="whitespace-pre-wrap text-[0.84rem] leading-relaxed text-navy">{m.body}</p>
              </div>
            )
          })}
        </div>

        <form onSubmit={submit} className="border-t border-line p-3">
          <textarea
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            rows={2}
            placeholder={isInternal ? 'Internal note (only agents see this)…' : 'Reply to the requester…'}
            className={inputCls}
          />
          <div className="mt-2 flex items-center justify-between gap-2">
            <label className="inline-flex items-center gap-1.5 text-[0.72rem] font-semibold text-ink-soft">
              <input
                type="checkbox"
                checked={isInternal}
                onChange={(e) => setIsInternal(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-forest"
              />
              Internal note
            </label>
            <button type="submit" className="inline-flex items-center gap-1.5 rounded-xl bg-forest px-3 py-1.5 text-xs font-semibold text-white hover:bg-forest-dark">
              <Send size={12} /> {isInternal ? 'Add internal note' : 'Send reply'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}