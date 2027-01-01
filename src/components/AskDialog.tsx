import type { ComponentChildren } from 'preact';
import { useRef } from 'preact/hooks';
import { SessionDialog } from './SessionDialog';

export interface Question {
  title: string;
  body: ComponentChildren;
  /** the button that does it, and the one that does not */
  yes: string;
  no: string;
  /** whether "yes" gives something up */
  danger?: boolean;
  onYes: () => void;
}

/** Asks before something is done to the run. "Yes" acts once the dialog has closed and given focus back. */
export function AskDialog({ question: q, onClose }: { question: Question; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const agreed = useRef(false);
  return (
    <SessionDialog
      dialog={dialog}
      busy={false}
      step={q.title}
      title={q.title}
      body={q.body}
      buttons={[
        {
          label: q.yes,
          style: q.danger ? 'danger' : 'primary',
          onClick: () => {
            agreed.current = true;
            dialog.current?.close();
          },
        },
        { label: q.no, focus: q.danger ?? false, onClick: () => dialog.current?.close() },
      ]}
      onClose={() => {
        onClose();
        if (agreed.current) q.onYes();
      }}
    />
  );
}
