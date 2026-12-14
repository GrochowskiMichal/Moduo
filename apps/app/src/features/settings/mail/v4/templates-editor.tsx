// Settings → Mail → Templates and snippets (Mail v4, 14 a; the editor MV4-4 left for
// here): list, create, rename, edit and delete the templates the composer's ⌘; picker
// reads (settings items of kind `template`), then the `;;` snippets as today. An edit
// keeps every field it doesn't show (recipients, files). Delete asks in the page.

import { Plus } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { templateMeta, templatesFromItems } from "@/features/email/v4/templates";
import type { EmailSettingsItem } from "@/lib/runtime.types.email";

import { PrefGroup, PrefRow } from "../../sections/preferences-section";
import { type ItemActions, SnippetsGroup } from "../items-groups";

type Draft = { id: string | null; name: string; subject: string; body: string };

const BLANK: Draft = { id: null, name: "", subject: "", body: "" };

function TemplateForm({
  draft,
  onChange,
  onSave,
  onCancel,
}: {
  draft: Draft;
  onChange: (d: Draft) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const ready = draft.name.trim() && draft.body.trim();
  return (
    <form
      aria-label={draft.id ? `Edit template ${draft.name}` : "New template"}
      className="flex flex-col gap-2 py-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) onSave();
      }}
    >
      <Input
        aria-label="Template name"
        placeholder="Name"
        value={draft.name}
        onChange={(e) => onChange({ ...draft, name: e.target.value })}
      />
      <Input
        aria-label="Template subject"
        placeholder="Subject (a new email only)"
        value={draft.subject}
        onChange={(e) => onChange({ ...draft, subject: e.target.value })}
      />
      <Textarea
        aria-label="Template text"
        placeholder="Hi {first name}, …"
        value={draft.body}
        onChange={(e) => onChange({ ...draft, body: e.target.value })}
      />
      <span className="text-xs text-muted-foreground">
        Words in braces are blanks: {"{first name}"} and {"{topic}"} fill in, the rest wait for you.
      </span>
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={!ready}>
          {draft.id ? "Save" : "Add template"}
        </Button>
      </div>
    </form>
  );
}

export function TemplatesEditor({
  items,
  actions,
}: {
  items: readonly EmailSettingsItem[];
  actions: ItemActions;
}) {
  const templates = templatesFromItems(items);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const save = () => {
    if (!draft) return;
    const value = { name: draft.name.trim(), subject: draft.subject, body: draft.body };
    const item = draft.id ? items.find((i) => i.id === draft.id) : null;
    if (item) actions.update(item, { ...item.value, ...value });
    else actions.add("template", { ...value, to: [], cc: [], files: [] });
    setDraft(null);
  };
  return (
    <div className="flex flex-col gap-8">
      <PrefGroup label="Templates" description="⌘; in the composer lists them.">
        {templates.map((t) =>
          draft?.id === t.id ? (
            <TemplateForm
              key={t.id}
              draft={draft}
              onChange={setDraft}
              onSave={save}
              onCancel={() => setDraft(null)}
            />
          ) : (
            <PrefRow key={t.id} title={t.name} description={templateMeta(t) || undefined}>
              {asking === t.id ? (
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setAsking(null)}>
                    Keep
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => {
                      setAsking(null);
                      actions.remove(t.id);
                    }}
                  >
                    Delete {t.name}
                  </Button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Edit ${t.name}`}
                    onClick={() =>
                      setDraft({ id: t.id, name: t.name, subject: t.subject, body: t.body })
                    }
                  >
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Delete ${t.name}`}
                    onClick={() => setAsking(t.id)}
                  >
                    Delete
                  </Button>
                </div>
              )}
            </PrefRow>
          ),
        )}
        {draft && draft.id === null ? (
          <TemplateForm
            draft={draft}
            onChange={setDraft}
            onSave={save}
            onCancel={() => setDraft(null)}
          />
        ) : (
          <div className="py-4">
            <Button size="sm" variant="outline" onClick={() => setDraft(BLANK)}>
              <Plus aria-hidden />
              New template
            </Button>
          </div>
        )}
      </PrefGroup>
      <SnippetsGroup items={items as EmailSettingsItem[]} actions={actions} />
    </div>
  );
}
