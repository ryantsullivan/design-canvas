// The way back when somebody went so far that nothing on the canvas is in view.
import { Button } from '@canvas/design';

export function Away({ onBack }: { onBack: () => void }) {
  return (
    <div className="dz-away">
      <Button size="sm" onClick={onBack}>
        Back to content
      </Button>
    </div>
  );
}
