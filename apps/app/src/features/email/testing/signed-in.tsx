// Tests: renders under a signed-in person, so Mail v4's per-person device stores
// (person-key.ts: grouped senders, recent searches, seen today, Recently seen) have
// someone to keep things for. Without it they read and write nothing, as signed out.

import { type ReactNode, useContext } from "react";

import { AuthContext } from "@/providers/auth-provider";

export const TEST_PERSON = "person-test";

export function SignedIn({
  userId = TEST_PERSON,
  children,
}: {
  userId?: string;
  children: ReactNode;
}) {
  const base = useContext(AuthContext);
  return (
    <AuthContext.Provider value={{ ...base, userId, isSignedIn: true, loading: false }}>
      {children}
    </AuthContext.Provider>
  );
}
