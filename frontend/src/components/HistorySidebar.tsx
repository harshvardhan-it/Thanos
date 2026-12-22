import { AnimatePresence, motion } from 'framer-motion'
import {
  AlertCircle,
  Check,
  Edit3,
  Loader2,
  LogOut,
  MessageSquarePlus,
  MessagesSquare,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { useRef, useState } from 'react'
import { usePrefersReducedMotion } from '../three/capabilities'
import type { ConversationSummary } from '../types/thanos'
import { useModalDialog } from './useModalDialog'

interface HistorySidebarProps {
  open: boolean
  onClose: () => void
  conversations: ConversationSummary[]
  activeConversationId: string | null
  loading: boolean
  error: string | null
  searchQuery: string
  onSearchChange: (value: string) => void
  onRetryLoad: () => void
  onSelectConversation: (conversationId: string) => void
  onRenameConversation: (conversationId: string, newTitle: string) => Promise<void>
  onDeleteConversation: (conversationId: string) => Promise<void>
  onNewConversation: () => void
  currentUsername?: string
  onLogout?: () => void
}

export function HistorySidebar({
  open,
  onClose,
  conversations,
  activeConversationId,
  loading,
  error,
  searchQuery,
  onSearchChange,
  onRetryLoad,
  onSelectConversation,
  onRenameConversation,
  onDeleteConversation,
  onNewConversation,
  currentUsername,
  onLogout,
}: HistorySidebarProps) {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const drawerRef = useRef<HTMLElement>(null)
  const reducedMotion = usePrefersReducedMotion()
  useModalDialog(drawerRef, open, onClose)

  const startEditing = (conv: ConversationSummary) => {
    setEditingId(conv.id)
    setEditTitle(conv.title)
  }

  const submitRename = async (id: string) => {
    if (!editTitle.trim()) return
    setBusyId(id)
    try {
      await onRenameConversation(id, editTitle.trim())
      setEditingId(null)
    } finally {
      setBusyId(null)
    }
  }

  const handleDelete = async (id: string) => {
    setBusyId(id)
    try {
      await onDeleteConversation(id)
      setConfirmDeleteId(null)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reducedMotion ? undefined : { opacity: 0 }}
            transition={reducedMotion ? { duration: 0 } : undefined}
            onClick={onClose}
            className="fixed inset-0 z-40 bg-[#0b0a0c]/70 backdrop-blur-sm"
          />
          <motion.aside
            ref={drawerRef}
            initial={reducedMotion ? false : { x: '-100%' }}
            animate={{ x: 0 }}
            exit={reducedMotion ? undefined : { x: '-100%' }}
            transition={reducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 320, damping: 32 }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="history-drawer-title"
            className="fixed left-0 top-0 z-50 flex h-full w-full max-w-80 flex-col border-r border-white/10 bg-[#0b0a0c] p-4 shadow-2xl sm:p-5"
          >
            <div className="flex items-center justify-between border-b border-white/8 pb-4">
              <div className="flex items-center gap-2">
                <MessagesSquare className="h-4 w-4 text-[#C6A15B]" />
                <h2 id="history-drawer-title" className="font-display text-sm font-semibold tracking-wide text-[#F8EFE4]">
                  Conversations
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close history"
                className="flex h-11 w-11 items-center justify-center rounded-lg text-neutral-400 transition hover:bg-white/5 hover:text-white sm:h-9 sm:w-9"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={onNewConversation}
              className="mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#C6A15B]/30 bg-[#C6A15B]/10 px-3.5 py-2.5 text-xs font-medium text-[#F8EFE4] transition hover:bg-[#C6A15B]/20 sm:min-h-10"
            >
              <MessageSquarePlus className="h-4 w-4 text-[#C6A15B]" />
              New Orchestration
            </button>

            {currentUsername && onLogout && (
              <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-white/8 bg-white/[0.02] px-3 py-1.5">
                <span className="truncate font-mono text-[11px] text-neutral-300" title={currentUsername}>
                  @{currentUsername}
                </span>
                <button
                  type="button"
                  onClick={onLogout}
                  aria-label="Sign out"
                  className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-[#F8EFE4] transition hover:border-[#C6A15B]/40 hover:bg-[#C6A15B]/15"
                >
                  <LogOut className="h-3.5 w-3.5 text-[#C6A15B]" />
                  Sign out
                </button>
              </div>
            )}

            <div className="relative mt-3">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-500" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search conversations…"
                aria-label="Search conversations"
                className="w-full rounded-xl border border-white/10 bg-[#0b0a0c]/40 py-2 pl-8 pr-3 text-xs text-white placeholder:text-neutral-500 focus:border-amber-400/40 focus:outline-none"
              />
            </div>

            <div className="mt-4 flex-1 space-y-2 overflow-y-auto pr-1">
              {loading ? (
                <div className="flex flex-col items-center justify-center py-12 text-xs text-neutral-400">
                  <Loader2 className="mb-2 h-5 w-5 animate-spin text-amber-400" />
                  Loading conversations…
                </div>
              ) : error ? (
                <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3.5 text-xs text-red-200">
                  <div className="flex items-center gap-2 font-medium">
                    <AlertCircle className="h-4 w-4 text-red-400" />
                    Failed to load history
                  </div>
                  <p className="mt-1 text-red-200/80">{error}</p>
                  <button
                    type="button"
                    onClick={onRetryLoad}
                    className="mt-2 rounded-lg border border-red-400/30 bg-red-500/15 px-2.5 py-1 text-[11px] font-medium hover:bg-red-500/25"
                  >
                    Retry
                  </button>
                </div>
              ) : conversations.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-center">
                  <p className="text-xs font-medium text-neutral-300">
                    {searchQuery ? 'No matching conversations' : 'No saved threads yet'}
                  </p>
                  <p className="mt-1 max-w-[200px] text-[11px] leading-relaxed text-neutral-500">
                    {searchQuery
                      ? 'Try a different search term.'
                      : 'Submit a prompt to automatically save your orchestration history.'}
                  </p>
                </div>
              ) : (
                conversations.map((conv) => {
                  const isActive = conv.id === activeConversationId
                  const isEditing = editingId === conv.id
                  const isBusy = busyId === conv.id

                  return (
                    <div
                      key={conv.id}
                      className={`group rounded-xl border p-2.5 transition ${
                        isActive
                          ? 'border-amber-400/35 bg-amber-400/10'
                          : 'border-white/8 bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.05]'
                      }`}
                    >
                      {isEditing ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void submitRename(conv.id)
                              if (e.key === 'Escape') setEditingId(null)
                            }}
                            aria-label="Rename conversation title"
                            className="min-w-0 flex-1 rounded-lg border border-white/20 bg-[#0b0a0c]/60 px-2 py-1 text-xs text-white focus:outline-none"
                            autoFocus
                          />
                          <button
                            type="button"
                            disabled={isBusy}
                            aria-label="Save title"
                            onClick={() => void submitRename(conv.id)}
                            className="rounded p-1 text-emerald-300 hover:bg-white/10"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="Cancel rename"
                            onClick={() => setEditingId(null)}
                            className="rounded p-1 text-neutral-400 hover:bg-white/10"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => onSelectConversation(conv.id)}
                            className="min-h-11 min-w-0 flex-1 py-1 text-left sm:min-h-0 sm:py-0"
                          >
                            <p className="truncate text-xs font-medium text-neutral-100">
                              {conv.title}
                            </p>
                            <p className="mt-0.5 text-[10px] text-neutral-500">
                              {conv.message_count} messages · {conv.mode}
                            </p>
                          </button>

                          <div className="flex shrink-0 items-center gap-1 opacity-85 transition group-hover:opacity-100">
                            {confirmDeleteId === conv.id ? (
                              <>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  aria-label={`Confirm delete ${conv.title}`}
                                  onClick={() => void handleDelete(conv.id)}
                                  className="inline-flex h-9 w-9 items-center justify-center rounded bg-red-500/20 text-red-300 hover:bg-red-500/35 sm:h-7 sm:w-7"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  aria-label="Cancel delete"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="inline-flex h-9 w-9 items-center justify-center rounded text-neutral-400 hover:bg-white/10 hover:text-white sm:h-7 sm:w-7"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  aria-label={`Rename ${conv.title}`}
                                  onClick={() => startEditing(conv)}
                                  className="inline-flex h-9 w-9 items-center justify-center rounded text-neutral-400 hover:bg-white/10 hover:text-white sm:h-7 sm:w-7"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  aria-label={`Delete ${conv.title}`}
                                  onClick={() => setConfirmDeleteId(conv.id)}
                                  className="inline-flex h-9 w-9 items-center justify-center rounded text-neutral-400 hover:bg-red-500/15 hover:text-red-300 sm:h-7 sm:w-7"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })
              )}
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  )
}
