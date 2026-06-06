import { redirect } from "next/navigation";
import { headers } from "next/headers";

import { Sidebar } from "@/components/chat/sidebar";
import { auth } from "@/lib/auth";

export default async function ChatLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");

  return (
    <div className="flex h-screen w-full overflow-hidden">
      <Sidebar
        user={{ name: session.user.name, email: session.user.email }}
      />
      <main className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
        {children}
      </main>
    </div>
  );
}
