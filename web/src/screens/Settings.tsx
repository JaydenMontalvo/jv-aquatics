import { useState } from 'react'
import { api } from '../api'
import { Checkbox, Field, FieldRow } from '../components/Field'
import { Card } from '../components/Card'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { PageHeader } from '../components/PageHeader'
import { Notice, ResourceView, SkeletonLines } from '../components/States'
import { StatusWord } from '../components/StatusWord'
import { useResource } from '../hooks/useResource'
import { useShop } from '../hooks/useShop'
import { useSubmit } from '../hooks/useSubmit'
import { useToast } from '../hooks/useToast'
import type { ThemeChoice } from '../hooks/useTheme'
import { setThemeChoice, useThemeChoice } from '../hooks/useTheme'
import { formatDateTime } from '../lib/dates'
import { formatNumber } from '../lib/units'
import type { EtsyStatus, Settings as ShopSettings } from '../types'
import './Settings.css'

const CURRENCIES: [code: string, name: string][] = [
  ['USD', 'US dollar'],
  ['CAD', 'Canadian dollar'],
  ['GBP', 'Pound sterling'],
  ['EUR', 'Euro'],
  ['AUD', 'Australian dollar'],
]

function ShopForm({ settings, onSaved }: { settings: ShopSettings; onSaved: (settings: ShopSettings) => void }) {
  const [name, setName] = useState(settings.shop_name)
  const [currency, setCurrency] = useState(settings.currency)
  const [nameError, setNameError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const toast = useToast()
  const { busy, error, run } = useSubmit()
  const currencies = CURRENCIES.some(([code]) => code === settings.currency)
    ? CURRENCIES
    : [...CURRENCIES, [settings.currency, settings.currency] as [string, string]]
  const changed = name.trim() !== settings.shop_name || currency !== settings.currency

  return (
    <form
      className="settings-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        if (name.trim() === '') return setNameError('Give the shop a name.')
        setNameError(null)
        void run(async () => {
          onSaved(await api.settings.update({ shop_name: name.trim(), currency }))
          setSaved(true)
          toast.done('Settings saved')
        })
      }}
    >
      <FieldRow>
        <Field label="Shop name" error={nameError}>
          {(control) => (
            <input
              {...control}
              value={name}
              onChange={(event) => {
                setName(event.target.value)
                setSaved(false)
              }}
            />
          )}
        </Field>
        <Field label="Currency" hint="Only changes how amounts are shown.">
          {(control) => (
            <select
              {...control}
              value={currency}
              onChange={(event) => {
                setCurrency(event.target.value)
                setSaved(false)
              }}
            >
              {currencies.map(([code, label]) => (
                <option key={code} value={code}>
                  {label} ({code})
                </option>
              ))}
            </select>
          )}
        </Field>
      </FieldRow>
      <div className="inline">
        <button type="submit" className="button primary" disabled={busy || !changed}>
          {busy ? 'Saving' : 'Save settings'}
        </button>
        {saved && !changed && (
          <span className="muted" role="status">
            Saved.
          </span>
        )}
        {error && (
          <span className="field-error" role="alert">
            {error}
          </span>
        )}
      </div>
    </form>
  )
}

function Etsy({ status, onChange }: { status: EtsyStatus; onChange: (status?: EtsyStatus) => void }) {
  const onThisComputer = useShop().access?.this_computer ?? true
  const { busy, error, run } = useSubmit()
  const [synced, setSynced] = useState<string | null>(null)

  if (!status.configured) {
    return (
      <div className="settings-text">
        <p>
          <StatusWord tone="neutral">Not set up</StatusWord>
        </p>
        <p>
          To sync orders straight from Etsy, you first register a Seller App on Etsy's developer site, which gives you a
          key. Put that key in this app's local config file and restart it; see the README for the steps.
        </p>
        <p className="muted">Until then, importing an Etsy order file from the Import screen does the same job.</p>
      </div>
    )
  }

  const connect = () =>
    void run(async () => {
      const { authorize_url } = await api.etsy.connect()
      // Etsy sends the browser back to this screen once access has been approved.
      window.location.assign(authorize_url)
      onChange()
    })

  const sync = () =>
    void run(async () => {
      const result = await api.etsy.sync()
      setSynced(
        result.rows_imported === 0
          ? 'Synced. There were no new sales.'
          : `Synced. ${formatNumber(result.rows_imported)} new ${result.rows_imported === 1 ? 'sale' : 'sales'}${result.rows_unmatched > 0 ? `, ${formatNumber(result.rows_unmatched)} waiting to be matched` : ''}.`,
      )
      onChange()
    })

  return (
    <div className="settings-text">
      {status.connected ? (
        <>
          <p className="settings-status">
            <StatusWord tone="ok">Connected</StatusWord>
            {status.shop_name && <span className="muted"> to the Etsy shop {status.shop_name}</span>}
          </p>
          <p className="muted">
            {status.last_sync_at
              ? `Last synced ${formatDateTime(status.last_sync_at)}${status.last_sync ? `: ${formatNumber(status.last_sync.rows_imported)} new, ${formatNumber(status.last_sync.rows_duplicate)} already here, ${formatNumber(status.last_sync.rows_unmatched)} needing a match` : ''}.`
              : 'Not synced yet.'}
          </p>
          <div className="inline">
            <button type="button" className="button primary" disabled={busy} onClick={sync}>
              {busy ? 'Working' : 'Sync now'}
            </button>
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => void run(async () => onChange(await api.etsy.disconnect()))}
            >
              Disconnect
            </button>
            {synced && (
              <span className="muted" role="status">
                {synced}
              </span>
            )}
          </div>
        </>
      ) : (
        <>
          <p>
            <StatusWord tone="neutral">Not connected</StatusWord>
          </p>
          <p className="muted">Once connected, new Etsy orders can be synced without downloading a file.</p>
          <div className="inline">
            {onThisComputer ? (
              <button type="button" className="button" disabled={busy} onClick={connect}>
                Connect to Etsy
              </button>
            ) : (
              <p className="settings-status">Connect Etsy on the computer.</p>
            )}
          </div>
        </>
      )}
      {error && <Notice tone="problem">{error}</Notice>}
    </div>
  )
}

function AssistantSettings({
  settings,
  onSaved,
}: {
  settings: ShopSettings
  onSaved: (settings: ShopSettings) => void
}) {
  const toast = useToast()
  const { busy, error, run } = useSubmit()
  const status = useResource('assistant:status', api.assistant.status)
  return (
    <div className="settings-text">
      <p className="settings-status">
        {status.data ? (
          status.data.available ? (
            <StatusWord tone="ok">Ready</StatusWord>
          ) : (
            <>
              <StatusWord tone="warn">Not available</StatusWord>
              <span className="muted"> {status.data.reason} See the README for how to set it up.</span>
            </>
          )
        ) : (
          <span className="muted">Checking</span>
        )}
      </p>
      <Checkbox
        label="Let the assistant see Etsy sales records"
        checked={settings.assistant_can_see_etsy_records}
        disabled={busy}
        onChange={(checked) =>
          void run(async () => {
            onSaved(await api.settings.update({ assistant_can_see_etsy_records: checked }))
            toast.done(checked ? 'The assistant can now see Etsy sales' : 'Etsy sales are hidden from the assistant')
          })
        }
        hint={
          <>
            Off unless you turn it on. Etsy places limits on using data obtained from Etsy with AI systems, so read
            Etsy's terms and decide for yourself. While this is off, the assistant only sees your stock and in-person
            sales, and it says so when that matters.
          </>
        }
      />
      {error && <Notice tone="problem">{error}</Notice>}
    </div>
  )
}

/** How to reach the app from a phone, and who is paired. What it shows depends on which device is asking. */
function PhoneAccess() {
  const { access, setAccess } = useShop()
  const toast = useToast()
  const [confirming, setConfirming] = useState(false)

  if (!access) return <p className="card-note">This version of the app does not report phone access.</p>
  if (!access.this_computer) {
    return (
      <p className="settings-status">
        <StatusWord tone="ok">This phone is paired</StatusWord>
      </p>
    )
  }
  if (!access.phone_mode) {
    return (
      <div className="settings-text">
        <p className="muted">To use the app from your phone at home, start it on the computer with this command:</p>
        <p className="settings-command mono">jvaq serve --phone</p>
      </div>
    )
  }
  return (
    <div className="settings-text">
      <p className="muted">On your phone, on the same Wi-Fi, open:</p>
      <p className="settings-command mono">{access.phone_url}</p>
      <p className="muted">Then type this PIN:</p>
      <p className="settings-pin mono" aria-label={`PIN ${(access.pin ?? '').split('').join(' ')}`}>
        {access.pin}
      </p>
      <p className="muted">
        {access.paired_devices === 0
          ? 'No phone is paired yet.'
          : `${access.paired_devices} ${access.paired_devices === 1 ? 'phone is' : 'phones are'} paired.`}
      </p>
      {access.paired_devices > 0 && (
        <div className="inline">
          <button type="button" className="button small" onClick={() => setConfirming(true)}>
            Forget all phones
          </button>
        </div>
      )}
      {confirming && (
        <ConfirmDialog
          title="Forget all phones?"
          confirmLabel="Forget them"
          onClose={() => setConfirming(false)}
          onConfirm={async () => {
            setAccess(await api.access.forget())
            setConfirming(false)
            toast.done('All phones forgotten')
          }}
        >
          Every paired phone will have to type the PIN again before it can use the app.
        </ConfirmDialog>
      )}
    </div>
  )
}

const THEMES: [choice: ThemeChoice, label: string][] = [
  ['system', 'Match this computer'],
  ['light', 'Light'],
  ['dark', 'Dark'],
]

function Appearance() {
  const choice = useThemeChoice()
  return (
    <fieldset className="settings-theme">
      <legend className="visually-hidden">Theme</legend>
      {THEMES.map(([value, label]) => (
        <label key={value}>
          <input type="radio" name="theme" checked={choice === value} onChange={() => setThemeChoice(value)} />
          {label}
        </label>
      ))}
    </fieldset>
  )
}

export function Settings() {
  const shop = useShop()
  const settings = useResource('settings', api.settings.get)
  const etsy = useResource('etsy', api.etsy.status)
  const saved = (next: ShopSettings) => {
    settings.setData(next)
    shop.setSettings(next)
  }

  return (
    <>
      <PageHeader title="Settings" />
      <div className="cards settings">
        <Card title="Use on your phone">
          <PhoneAccess />
        </Card>
        <Card title="Shop">
          <ResourceView resource={settings} skeleton={<SkeletonLines lines={3} />}>
            {(data) => <ShopForm settings={data} onSaved={saved} />}
          </ResourceView>
        </Card>
        <Card title="Etsy">
          <ResourceView resource={etsy} skeleton={<SkeletonLines lines={3} />}>
            {(status) => <Etsy status={status} onChange={(next) => (next ? etsy.setData(next) : etsy.reload())} />}
          </ResourceView>
        </Card>
        <Card title="Assistant">
          <ResourceView resource={settings} skeleton={<SkeletonLines lines={4} />}>
            {(data) => <AssistantSettings settings={data} onSaved={saved} />}
          </ResourceView>
        </Card>
        <Card title="Appearance">
          <Appearance />
        </Card>
      </div>
    </>
  )
}
