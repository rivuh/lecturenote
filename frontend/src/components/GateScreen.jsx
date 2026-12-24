import { FULL_APP } from '../engine/fullApp.js';
import { takeOver } from '../engine/tab.js';

const primary = 'inline-flex h-9 items-center rounded-lg bg-brand px-4 text-sm font-semibold text-white transition-colors duration-150 hover:bg-brand-deep';

/** Shown instead of the workspace while it can't be used. */
export function GateScreen({ screen, message }) {
  if (screen === 'starting') return <div className="h-dvh" aria-busy="true" />;
  let title = 'Lecture Notes is open in another tab';
  let text = message;
  let action = <button type="button" onClick={takeOver} className={primary}>Use this tab instead</button>;
  if (screen === 'setup') {
    title = 'Set up Lecture Notes first';
    text = 'Choose how your lectures are transcribed. It takes a minute, and you only do it once. Then come back to this page.';
    action = <a href={FULL_APP} className={primary}>Open setup</a>;
  }
  if (screen === 'failed') {
    title = 'Your lectures could not be opened';
    text = `The browser reported: ${message}. Nothing was changed. Reload to try again, and check that this isn’t a private window.`;
    action = <button type="button" onClick={() => window.location.reload()} className={primary}>Reload</button>;
  }
  return (
    <main className="grid h-dvh place-items-center p-6">
      <div className="max-w-md rounded-xl border border-line bg-surface p-6">
        <h1 className="font-heading text-xl font-bold tracking-tight">{title}</h1>
        <p className="mt-2 mb-5 text-sm leading-relaxed text-muted">{text}</p>
        {action}
      </div>
    </main>
  );
}
