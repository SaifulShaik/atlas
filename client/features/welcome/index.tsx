/** Set-up for a new, empty vault. Shown instead of the app until it is finished. */
export default function Welcome({ onDone }: { onDone: () => void }) {
  return (
    <button type="button" onClick={onDone}>
      Open the workspace
    </button>
  );
}
