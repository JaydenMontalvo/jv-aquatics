import type { FormEvent, KeyboardEvent } from 'react'
import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { errorMessage } from '../api/errors'
import { Collapsible } from '../components/Collapsible'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { Link } from '../components/Link'
import { Markdown } from '../components/Markdown'
import { PageHeader } from '../components/PageHeader'
import { ProposalBox } from '../components/ProposalBox'
import { EmptyState, ErrorState, Notice, ResourceView, SkeletonLines } from '../components/States'
import { navigate } from '../hooks/useLocation'
import { useResource } from '../hooks/useResource'
import { useShop } from '../hooks/useShop'
import { useToast } from '../hooks/useToast'
import { formatDateTime, formatDayMonth } from '../lib/dates'
import { describeToolInput, toolLabel } from '../lib/tools'
import type { AssistantStatus, Conversation, Message, Plant, Proposal, ToolCall } from '../types'
import './Assistant.css'

const STARTERS = [
  'What should I propagate this week?',
  'Which plants are making me the most money?',
  'What am I about to run out of?',
  'What should I think about growing next?',
]

type Thread = { id: number; messages: Message[] }
type Pending = { conversationId: number; content: string }

function Trace({ calls, plants }: { calls: ToolCall[]; plants: Plant[] }) {
  const plantName = (id: number) => plants.find((plant) => plant.id === id)?.name
  return (
    <Collapsible
      summary={`How it got this (${calls.length} ${calls.length === 1 ? 'step' : 'steps'})`}
      className="trace"
    >
      <ol>
        {calls.map((call, index) => {
          const asked = describeToolInput(call.input, plantName)
          return (
            <li key={index}>
              <p>
                <strong>{toolLabel(call.tool)}</strong>
                {asked && <span className="muted"> ({asked})</span>}
                {call.is_error && <span className="trace-error"> This step did not work.</span>}
              </p>
              <Collapsible summary="Show details" className="trace-details">
                <pre>{call.output_preview}</pre>
              </Collapsible>
            </li>
          )
        })}
      </ol>
    </Collapsible>
  )
}

type MessageProps = { message: Message; plants: Plant[]; fresh: boolean; onProposal: (proposal: Proposal) => void }

function MessageBlock({ message, plants, fresh, onProposal }: MessageProps) {
  const mine = message.role === 'user'
  return (
    <article className={`message${mine ? ' message-user' : ''}${fresh ? ' message-fresh' : ''}`}>
      <header>
        <span className="message-who">{mine ? 'You' : 'Assistant'}</span>
        <time dateTime={message.created_at}>{formatDateTime(message.created_at)}</time>
      </header>
      <div className="message-body">
        {mine ? <p>{message.content}</p> : <Markdown source={message.content} />}
        {message.error && (
          <Notice tone="problem">The assistant ran into a problem with this answer: {message.error}</Notice>
        )}
        {message.proposals.map((proposal) => (
          <ProposalBox key={proposal.id} proposal={proposal} onDecided={onProposal} />
        ))}
        {message.trace && message.trace.length > 0 && <Trace calls={message.trace} plants={plants} />}
      </div>
    </article>
  )
}

function Working({ content }: { content: string }) {
  return (
    <>
      <article className="message message-user message-fresh">
        <header>
          <span className="message-who">You</span>
        </header>
        <div className="message-body">
          <p>{content}</p>
        </div>
      </article>
      <article className="message message-fresh" role="status">
        <header>
          <span className="message-who">Assistant</span>
        </header>
        <div className="message-body working">
          <span className="working-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          Looking at your records
        </div>
      </article>
    </>
  )
}

type ComposerProps = {
  disabled: boolean
  busy: boolean
  draft: string
  onDraft: (text: string) => void
  onSend: (text: string) => void
}

function Composer({ disabled, busy, draft, onDraft, onSend }: ComposerProps) {
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (draft.trim() !== '' && !busy) onSend(draft.trim())
  }
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) submit(event)
  }
  return (
    <form className="composer" onSubmit={submit}>
      <label htmlFor="assistant-question">Your question</label>
      <textarea
        id="assistant-question"
        rows={2}
        placeholder="For example: what am I about to run out of?"
        value={draft}
        disabled={disabled}
        onChange={(event) => onDraft(event.target.value)}
        onKeyDown={onKeyDown}
      />
      <div className="composer-foot">
        <p>The assistant can only suggest changes. Nothing happens until you approve.</p>
        <button type="submit" className="button primary" disabled={disabled || busy || draft.trim() === ''}>
          {busy ? 'Working' : 'Ask'}
        </button>
      </div>
    </form>
  )
}

function Unavailable({ status }: { status: AssistantStatus }) {
  return (
    <Notice tone="warn">
      <strong>The assistant is not available.</strong> {status.reason ?? 'It has not been set up on this computer.'} The
      README explains how to set it up. Everything else in the app works without it, and earlier conversations can still
      be read.
    </Notice>
  )
}

type ListProps = {
  conversations: Conversation[]
  currentId: number | null
  suggestions: boolean
  pendingCount: number
  onRemove: (conversation: Conversation) => void
}

function ConversationList({ conversations, currentId, suggestions, pendingCount, onRemove }: ListProps) {
  return (
    <nav className="conversations" aria-label="Conversations">
      <Link to="/assistant" className="button">
        New conversation
      </Link>
      <Link
        to="/assistant/suggestions"
        className="conversation-suggestions"
        aria-current={suggestions ? 'page' : undefined}
      >
        Suggestions
        {pendingCount > 0 && <span className="tab-count">{pendingCount}</span>}
      </Link>
      {conversations.length === 0 ? (
        <p className="conversations-empty">Your conversations will be listed here.</p>
      ) : (
        <ul>
          {conversations.map((conversation) => (
            <li key={conversation.id}>
              <Link
                to={`/assistant/${conversation.id}`}
                aria-current={conversation.id === currentId ? 'page' : undefined}
              >
                <span className="conversation-title">{conversation.title}</span>
                <span className="conversation-date">{formatDayMonth(conversation.created_at)}</span>
              </Link>
              <button
                type="button"
                className="link-button quiet conversation-remove"
                onClick={() => onRemove(conversation)}
              >
                Delete<span className="visually-hidden"> conversation: {conversation.title}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </nav>
  )
}

function Suggestions({ onDecided }: { onDecided: (proposal: Proposal) => void }) {
  const proposals = useResource('proposals:pending', api.proposals.pending)
  const [decided, setDecided] = useState<Record<number, Proposal>>({})
  return (
    <section className="chat" aria-label="Suggestions">
      <div className="chat-scroll">
        <h2>Suggestions waiting for you</h2>
        <p className="muted chat-lead">
          Changes the assistant has suggested. Each one does nothing until you approve it.
        </p>
        <ResourceView resource={proposals} skeleton={<SkeletonLines lines={5} />}>
          {(list) =>
            list.length === 0 ? (
              <EmptyState title="No suggestions waiting">
                When the assistant thinks something should change, such as a price or a new batch, it appears here for a
                yes or no.
              </EmptyState>
            ) : (
              <div className="suggestion-list">
                {list.map((proposal) => (
                  <ProposalBox
                    key={proposal.id}
                    proposal={decided[proposal.id] ?? proposal}
                    onDecided={(next) => {
                      setDecided((current) => ({ ...current, [next.id]: next }))
                      onDecided(next)
                    }}
                  />
                ))}
              </div>
            )
          }
        </ResourceView>
      </div>
    </section>
  )
}

type Props = { conversationId: number | null; suggestions: boolean }

export function Assistant({ conversationId, suggestions }: Props) {
  const { counts, refreshCounts } = useShop()
  const toast = useToast()
  const status = useResource('assistant:status', api.assistant.status)
  const conversations = useResource('assistant:conversations', api.assistant.conversations)
  const plants = useResource('plants:all', () => api.plants.list(true))
  const [thread, setThread] = useState<Thread | null>(null)
  const [loadError, setLoadError] = useState<unknown>(null)
  const [reloads, setReloads] = useState(0)
  const [pending, setPending] = useState<Pending | null>(null)
  const [draft, setDraft] = useState('')
  const [removing, setRemoving] = useState<Conversation | null>(null)
  // Messages that arrived in this visit ease in; ones loaded from history just appear.
  const [freshIds, setFreshIds] = useState<number[]>([])
  // A conversation that was just created here has nothing to fetch yet, and fetching it
  // would race with the first message being sent.
  const localThreadId = useRef<number | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (conversationId === null) {
      localThreadId.current = null
      setThread(null)
      return
    }
    if (localThreadId.current === conversationId) return
    let current = true
    localThreadId.current = null
    setThread(null)
    setLoadError(null)
    api.assistant.conversation(conversationId).then(
      (detail) => {
        if (current) setThread({ id: conversationId, messages: detail.messages })
      },
      (error: unknown) => {
        if (current) setLoadError(error)
      },
    )
    return () => {
      current = false
    }
  }, [conversationId, reloads])

  const messageCount = thread?.messages.length ?? 0
  useEffect(() => {
    // Scroll the conversation itself, never the page, so the question box stays put.
    const scroller = scrollRef.current
    scroller?.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' })
  }, [messageCount, pending])

  const send = async (content: string) => {
    setDraft('')
    let id = conversationId
    try {
      if (id === null) {
        id = (await api.assistant.createConversation()).id
        localThreadId.current = id
        setThread({ id, messages: [] })
        navigate(`/assistant/${id}`)
      }
      const target = id
      setPending({ conversationId: target, content })
      const exchange = await api.assistant.send(target, content)
      setFreshIds((ids) => [...ids, exchange.assistant.id])
      setThread((current) =>
        current?.id === target
          ? { id: target, messages: [...current.messages, exchange.user, exchange.assistant] }
          : current,
      )
      if (exchange.assistant.proposals.length > 0) refreshCounts()
    } catch (error) {
      toast.problem(`Your question was not answered. ${errorMessage(error)}`)
      setDraft(content)
    } finally {
      setPending(null)
      conversations.reload()
    }
  }

  const decided = (proposal: Proposal) => {
    setThread(
      (current) =>
        current && {
          ...current,
          messages: current.messages.map((message) => ({
            ...message,
            proposals: message.proposals.map((item) => (item.id === proposal.id ? proposal : item)),
          })),
        },
    )
    if (proposal.status === 'approved') toast.done('Suggestion approved and applied')
    else if (proposal.status === 'rejected') toast.done('Suggestion set aside. Nothing was changed')
    else toast.problem(`The suggestion could not be applied. ${proposal.result ?? ''}`)
    refreshCounts()
    plants.reload()
  }

  const available = status.data?.available ?? false
  const isWorking = pending !== null && pending.conversationId === conversationId
  const isEmpty = !isWorking && (conversationId === null || thread?.messages.length === 0)
  const plantList = plants.data ?? []

  return (
    <>
      <PageHeader
        title="Assistant"
        lead="Ask about your shop in your own words. It reads your stock and sales and can suggest changes, which only happen if you approve them."
      />
      <div className="assistant">
        <ResourceView resource={conversations} skeleton={<SkeletonLines lines={6} />} className="assistant-side">
          {(list) => (
            <ConversationList
              conversations={list}
              currentId={conversationId}
              suggestions={suggestions}
              pendingCount={counts.suggestions}
              onRemove={setRemoving}
            />
          )}
        </ResourceView>

        {suggestions ? (
          <Suggestions onDecided={decided} />
        ) : (
          <section className="chat" aria-label="Conversation">
            <div className="chat-scroll" ref={scrollRef}>
              {status.data && !status.data.available && <Unavailable status={status.data} />}
              {status.error !== null && status.data === undefined && (
                <ErrorState error={status.error} onRetry={status.reload} />
              )}
              {loadError !== null && <ErrorState error={loadError} onRetry={() => setReloads((count) => count + 1)} />}
              {conversationId !== null && thread === null && loadError === null && <SkeletonLines lines={6} />}
              {thread?.messages.map((message) => (
                <MessageBlock
                  key={message.id}
                  message={message}
                  plants={plantList}
                  fresh={freshIds.includes(message.id)}
                  onProposal={decided}
                />
              ))}
              {isWorking && pending && <Working content={pending.content} />}
              {isEmpty && available && (
                <div className="starters">
                  <p className="muted">Not sure what to ask? Press one of these:</p>
                  <ul>
                    {STARTERS.map((question) => (
                      <li key={question}>
                        <button type="button" className="button" onClick={() => void send(question)}>
                          {question}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
            <Composer
              disabled={!available}
              busy={pending !== null}
              draft={draft}
              onDraft={setDraft}
              onSend={(text) => void send(text)}
            />
          </section>
        )}
      </div>
      {removing && (
        <ConfirmDialog
          title="Delete this conversation?"
          confirmLabel="Delete conversation"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await api.assistant.removeConversation(removing.id)
            setRemoving(null)
            toast.done('Conversation deleted')
            conversations.reload()
            if (removing.id === conversationId) navigate('/assistant')
          }}
        >
          "{removing.title}" will be removed from this list. Changes you approved from it stay in place.
        </ConfirmDialog>
      )}
    </>
  )
}
