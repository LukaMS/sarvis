// Web: no camera scanning, typed entry only (P4B.3).
interface Props {
  focused: boolean;
  paused: boolean;
  onCode: (code: string) => void;
}

export function CameraScanner(_props: Props) {
  return null;
}
