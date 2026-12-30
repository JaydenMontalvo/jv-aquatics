import type { FormEvent, KeyboardEvent } from 'react'
import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { errorMessage } from '../api/errors'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { Link } from '../components/Link'
import { Markdown } from '../components/Markdown'
import { PageHeader } from '../components/PageHeader'
import { ProposalBox } from '../components/ProposalBox'
import { EmptyState, ErrorState, Notice, ResourceView, SkeletonLines } from '../components/States'
import { navigate } from '../hooks/useLocation'
import { useResource } from '../hooks/useResource'
import { formatDateTime, formatDayMonth } from '../lib/dates'
import { sentenceCase, toolLabel } from '../lib/labels'
import type { AssistantStatus, Conversation, Message, Proposal, ToolCall } from '../types'
import './Assistant.css'

const STARTERS = [
  'What should I propagate this week?',
  'Which plants are making me the most money?',
  'What am I about to run out of?',
  'What should I think about growing next?',
]

type Thread = { id: number; messages: Message[] }
type Pending = { conversationId: number; content: string }

function describeInput(input: unknown): string {
  if (input === null || input === undefined) return ''
  if (typeof input !== 'object') return String(input)
  return Object.entries(input as Record<string, unknown>)
    .map(
      ([key, value]) =>
        `${sentenceCase(key).toLowerCase()}: ${typeof value === 'object' ? JSON.stringify(value) : String(value)}`,
    )
    .join(', ')
}

function Trace({ calls }: { calls: ToolCall[] }) {
  return (
    <details className="trace">
      <summary>
        How it got this{' '}
        <span className="faint">
          ({calls.length} {calls.length === 1 ? 'step' : 'steps'})
        </span>
      </summary>
      <ol>
        {calls.map((call, index) => {
          const input = describeInput(call.input)
          return (
            <li key={index}>
              <p>
                <strong>{toolLabel(call.tool)}</strong>
                {input && <span className="muted"> ({input})</span>}
                {call.is_error && <span className="trace-error"> This step failed.</span>}
                {call.duration_ms !== null && <span className="faint mono"> {call.duration_ms} ms</span>}
              </p>
              <details>
                <summary>What came back</summary>
                <pre>{call.output_preview}</pre>
              </details>
            </li>
          )
        })}
      </ol>
    </details>
  )
}

function MessageBlock({ message, onProposal }: { message: Message; onProposal: (proposal: Proposal) => void }) {
  const mine = message.role === 'user'
  return (
    <article className={mine ? 'message message-user' : 'message'}>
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
        {message.trace && message.trace.length > 0 && <Trace calls={message.trace} />}
      </div>
    </article>
  )
}

function Working({ content }: { content: string }) {
  return (
    <>
      <article className="message message-user">
        <header>
          <span className="message-who">You</span>
        </header>
        <div className="message-body">
          <p>{content}</p>
        </div>
      </article>
      <article className="message" role="status">
        <header>
          <span className="message-who">Assistant</span>
        </header>
        <div className="message-body working">
          <span className="working-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          Looking through your records. This can take a few seconds.
        </div>
      </article>
    </>
  )
}

function Composer({
  disabled,
  busy,
  draft,
  onDraft,
  onSend,
}: {
  disabled: boolean
  busy: boolean
  draft: string
  onDraft: (text: string) => void
  onSend: (text: string) => void
}) {
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (draft.trim() !== '' && !busy) onSend(draft.trim())
  }
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) submit(event)
  }
  return (
    <form className="composer" onSubmit={submit}>
      <label htmlFor="assistant-question" className="visually-hidden">
        Your question
      </label>
      <textarea
        id="assistant-question"
        rows={2}
        placeholder="Ask about your stock, sales or what to grow"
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

function ConversationList({
  conversations,
  currentId,
  suggestions,
  pendingCount,
  onRemove,
}: {
  conversations: Conversation[]
  currentId: number | null
  suggestions: boolean
  pendingCount: number
  onRemove: (conversation: Conversation) => void
}) {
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
              <button type="button" className="link-button conversation-remove" onClick={() => onRemove(conversation)}>
                Delete<span className="visually-hidden"> conversation: {conversation.title}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </nav>
  )
}

function Suggestions({ onChanged }: { onChanged: () => void }) {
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
                      onChanged()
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
  const status = useResource('assistant:status', api.assistant.status)
  const conversations = useResource('assistant:conversations', api.assistant.conversations)
  const pendingProposals = useResource('proposals:count', api.proposals.pending)
  const [thread, setThread] = useState<Thread | null>(null)
  const [loadError, setLoadError] = useState<unknown>(null)
  const [reloads, setReloads] = useState(0)
  const [pending, setPending] = useState<Pending | null>(null)
  const [sendError, setSendError] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [removing, setRemoving] = useState<Conversation | null>(null)
  // A conversation that was just created here has nothing to fetch yet, and fetching it
  // would race with the first message being sent.
  const localThreadId = useRef<number | null>(null)
  const endRef = useRef<HTMLDivElement>(null)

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
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [messageCount, pending])

  const send = async (content: string) => {
    setSendError(null)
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
      setThread((current) =>
        current?.id === target
          ? { id: target, messages: [...current.messages, exchange.user, exchange.assistant] }
          : current,
      )
      if (exchange.assistant.proposals.length > 0) pendingProposals.reload()
    } catch (error) {
      setSendError(errorMessage(error))
      setDraft(content)
    } finally {
      setPending(null)
      conversations.reload()
    }
  }

  const updateProposal = (proposal: Proposal) => {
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
    pendingProposals.reload()
  }

  const available = status.data?.available ?? false
  const isWorking = pending !== null && pending.conversationId === conversationId
  const isEmpty = !isWorking && (conversationId === null || thread?.messages.length === 0)

  return (
    <>
      <PageHeader
        title="Assistant"
        lead="Ask questions about your own records in plain words. It reads your stock and sales, and can suggest changes for you to approve."
      />
      <div className="assistant">
        <ResourceView resource={conversations} skeleton={<SkeletonLines lines={6} />}>
          {(list) => (
            <ConversationList
              conversations={list}
              currentId={conversationId}
              suggestions={suggestions}
              pendingCount={pendingProposals.data?.length ?? 0}
              onRemove={setRemoving}
            />
          )}
        </ResourceView>

        {suggestions ? (
          <Suggestions onChanged={pendingProposals.reload} />
        ) : (
          <section className="chat" aria-label="Conversation">
            <div className="chat-scroll" aria-live="polite">
              {status.data && !status.data.available && <Unavailable status={status.data} />}
              {status.error !== null && status.data === undefined && (
                <ErrorState error={status.error} onRetry={status.reload} />
              )}
              {loadError !== null && <ErrorState error={loadError} onRetry={() => setReloads((count) => count + 1)} />}
              {conversationId !== null && thread === null && loadError === null && <SkeletonLines lines={6} />}
              {thread?.messages.map((message) => (
                <MessageBlock key={message.id} message={message} onProposal={updateProposal} />
              ))}
              {isWorking && pending && <Working content={pending.content} />}
              {isEmpty && available && (
                <div className="starters">
                  <p className="muted">Ask anything about the shop, or start with one of these:</p>
                  <ul>
                    {STARTERS.map((question) => (
                      <li key={question}>
                        <button type="button" className="link-button" onClick={() => void send(question)}>
                          {question}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {sendError && (
                <Notice tone="problem" onDismiss={() => setSendError(null)}>
                  Your question was not answered. {sendError}
                </Notice>
              )}
              <div ref={endRef} />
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
            conversations.reload()
            if (removing.id === conversationId) navigate('/assistant')
          }}
        >
          "{removing.title}" will be removed. Changes you approved from it stay in place.
        </ConfirmDialog>
      )}
    </>
  )
}
