import { useState } from "react";
import { FileUp, Loader2 } from "lucide-react";
import { Progress } from "@/components/ui/progress";

interface FileDropProps {
  id: string;
  title: string;
  hint: string;
  accept: string;
  onFile: (file: File) => void;
  fileName?: string;
  /** Set while the file is being uploaded or read; blocks choosing another. */
  busy?: { title: string; progress?: number } | null;
  testId?: string;
  inputTestId?: string;
}

/** Click, tap, keyboard or drag a file. Uses a real file input so it works with screen readers. */
export function FileDrop({ id, title, hint, accept, onFile, fileName, busy, testId, inputTestId }: FileDropProps) {
  const [over, setOver] = useState(false);
  return (
    <label
      htmlFor={id}
      className="sal-auth-drop"
      data-over={over || undefined}
      data-busy={busy ? true : undefined}
      data-testid={testId}
      onDragOver={(event) => { event.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        const file = event.dataTransfer.files[0];
        if (file && !busy) onFile(file);
      }}
    >
      <input
        id={id}
        type="file"
        className="sr-only"
        accept={accept}
        disabled={!!busy}
        data-testid={inputTestId}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) onFile(file);
        }}
      />
      {busy ? (
        <span className="sal-auth-drop-text" role="status">
          <Loader2 className="animate-spin" aria-hidden="true" />
          <strong>{busy.title}</strong>
          {busy.progress !== undefined && <Progress value={busy.progress} className="h-2 max-w-xs" aria-label="Upload progress" />}
        </span>
      ) : (
        <span className="sal-auth-drop-text">
          <FileUp aria-hidden="true" />
          <strong>{fileName || title}</strong>
          <span>{fileName ? "Choose a different file" : hint}</span>
        </span>
      )}
    </label>
  );
}
