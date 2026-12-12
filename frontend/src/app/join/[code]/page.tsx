import { Suspense } from "react";

import { PreJoinLobby } from "@/components/lobby/PreJoinLobby";

interface JoinPageProps {
  params: Promise<{ code: string }>;
}

async function JoinLobbyLoader({ params }: JoinPageProps) {
  const { code } = await params;
  return <PreJoinLobby rawCode={decodeURIComponent(code)} />;
}

export default function JoinPage({ params }: JoinPageProps) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-canvas text-sm text-ink-muted">
          Loading pre-join lobby...
        </div>
      }
    >
      <JoinLobbyLoader params={params} />
    </Suspense>
  );
}
