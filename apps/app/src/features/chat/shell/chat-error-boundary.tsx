// Around the Chat route (chat fixes D, CF-12, MOD-408): a render error inside
// Chat shows a quiet "Chat couldn't load" with Reload in the centre panel,
// never a blank page; the rest of the app keeps working. A new workspace
// (`resetKey`) tries again.

import { MessagesSquare } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode } from "react";

import { FeaturePanelsShell } from "@/components/app/feature-panels-shell";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { reloadOnceForChunkError } from "@/lib/chunk-reload";

type Props = {
  children: ReactNode;
  /** A change (another workspace) clears the error and draws Chat again. */
  resetKey?: string;
  /** Reload (default: the page). */
  onReload?: () => void;
};

type State = { failed: boolean };

export class ChatErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidUpdate(prev: Props): void {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("[chat] the screen crashed", error, info.componentStack);
    // A chunk from an older deploy: one reload fetches the new one.
    reloadOnceForChunkError(error);
  }

  private reload = (): void => {
    if (this.props.onReload) this.props.onReload();
    else window.location.reload();
  };

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <FeaturePanelsShell
        feature="chat"
        hideRight
        center={
          <div data-slot="chat-crashed" className="grid h-full place-items-center">
            <EmptyState
              icon={MessagesSquare}
              title="Chat couldn't load"
              description="Something went wrong on this screen. Reload to try again."
              action={
                <Button size="sm" onClick={this.reload}>
                  Reload
                </Button>
              }
            />
          </div>
        }
      />
    );
  }
}
