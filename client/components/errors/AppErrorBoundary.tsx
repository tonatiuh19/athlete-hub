import { Component, type ErrorInfo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Home, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { logger } from "@/utils/logger";
import { isChunkLoadError, reloadForStaleChunk } from "@/utils/chunkReload";

function ErrorFallback({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-[70vh] items-center justify-center px-6 py-16 animate-in fade-in duration-300">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 text-center shadow-lg">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-destructive/10">
          <AlertTriangle className="h-7 w-7 text-destructive" aria-hidden />
        </div>
        <h1 className="text-xl font-semibold text-foreground">{t("common.appError.title")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{t("common.appError.description")}</p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
          <Button onClick={onRetry} className="gap-2">
            <RotateCw className="h-4 w-4" aria-hidden />
            {t("common.appError.retry")}
          </Button>
          <Button variant="outline" className="gap-2" onClick={() => window.location.assign("/")}>
            <Home className="h-4 w-4" aria-hidden />
            {t("common.appError.home")}
          </Button>
        </div>
      </div>
    </div>
  );
}

interface Props {
  children: ReactNode;
  /** Change it (e.g. the pathname) to clear the error after navigation. */
  resetKey?: string;
}
interface State {
  error: Error | null;
}

/**
 * Catches render/lazy-load crashes so the app never collapses into an empty dark screen.
 * A stale chunk after a deploy reloads once; anything else shows a translated retry card.
 */
export default class AppErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (isChunkLoadError(error) && reloadForStaleChunk()) return;
    logger.error("[app] render crash", error, info.componentStack);
  }

  componentDidUpdate(prev: Props) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  render() {
    if (this.state.error) {
      return <ErrorFallback onRetry={() => window.location.reload()} />;
    }
    return this.props.children;
  }
}
