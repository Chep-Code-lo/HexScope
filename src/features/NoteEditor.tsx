import { useState } from "react";
import { Modal } from "../components/Shell";
import { useT } from "../lib/i18n";
import {
  docs,
  error,
  ui,
  changeNotes,
  selection,
  emptySelection,
  type Tab,
} from "../stores/state";
export function NoteEditor({ d, dialog }: { d: Tab; dialog: string }) {
  const t = useT(),
    // A native file drop can change the active tab while this modal is open.
    [target] = useState(() => {
      const old = d.notes?.find((n) => dialog === "edit:" + n.id);
      const { at, end } = selection.getState()[d.id] ?? emptySelection;
      const min = at < end ? at : end,
        max = at > end ? at : end;
      return {
        id: d.id,
        name: d.name,
        old,
        offset: old?.offset ?? String(min),
        length: old?.length ?? String(max - min + 1n),
      };
    }),
    { old, offset, length } = target,
    available =
      docs((s) => s.tabs.some((tab) => tab.id === target.id && !tab.stale)) &&
      (dialog === "note" || !!old),
    [body, set] = useState(old?.body ?? ""),
    [color, paint] = useState(old?.color ?? "#60a5fa"),
    [saving, setSaving] = useState(false);
  const dismiss = () => {
    if (!saving) ui.setState({ dialog: "" });
  };
  async function save() {
    if (!available || saving) return;
    setSaving(true);
    try {
      await changeNotes(target.id, {
        change: { id: old?.id ?? "", offset, length, body, color },
      });
      if (ui.getState().dialog === dialog) ui.setState({ dialog: "" });
    } catch (e) {
      error(e);
    } finally {
      setSaving(false);
    }
  }
  return (
    <Modal title={t("newNote")} dismiss={dismiss}>
      <p className="truncate" title={target.name}>
        {target.name}
      </p>
      {!available && <p role="alert">{t("changedFile")}</p>}
      <div className="tools">
        Offset {offset} · {length} B
        <input
          type="color"
          aria-label={t("accent")}
          disabled={saving}
          value={color}
          onChange={(e) => paint(e.target.value)}
        />
      </div>
      <textarea
        aria-label={t("newNote")}
        className="w-full mb-4"
        rows={5}
        readOnly={saving}
        autoFocus
        maxLength={1024}
        value={body}
        onChange={(e) => set(e.target.value)}
      />
      <button
        className="primary"
        disabled={saving || !available}
        onClick={() => void save()}
      >
        {t(saving ? "loading" : "save")}
      </button>
    </Modal>
  );
}
