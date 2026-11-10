"use client";

import * as React from "react";
import {
  LogOutIcon,
  RotateCcwIcon,
} from "lucide-react";
import { signOut } from "next-auth/react";
import { Button } from "@/components/ui/button";
import styles from "../projects.module.css";

/** Explicit "you're not on this private board" state — no silent bounce. */
export function NoAccessPanel({ email }: { email: string | null | undefined }) {
  return (
    <div className={styles["proj-noaccess"]} role="alert">
      <span className={styles["proj-noaccess-title"]}>This board is private.</span>
      <span>
        Your current session is signed in as{" "}
        <b style={{ color: "var(--ui-fg-1)" }}>{email ?? "an unrecognized account"}</b>. Projects is
        shared only between <b style={{ color: "var(--ui-fg-1)" }}>Leo</b>{" "}
        (leo.lecee@gmail.com / leo@capybaracoffeethailand.com) and{" "}
        <b style={{ color: "var(--ui-fg-1)" }}>Pierre</b>{" "}
        (pierre@capybaracoffeethailand.com).
      </span>
      <span>
        Sign out, then sign in again with one of those accounts. Nothing else on your
        screen changes and nothing you did is lost.
      </span>
      <div style={{ display: "flex", gap: 8, marginTop: 2 }}>
        <Button
          variant="primary"
          size="sm"
          onClick={() => void signOut({ callbackUrl: "/", redirect: true })}
        >
          <LogOutIcon size={13} /> Sign out &amp; switch account
        </Button>
        <Button variant="secondary" size="sm" onClick={() => window.location.reload()}>
          <RotateCcwIcon size={13} /> Reload
        </Button>
      </div>
      <span style={{ fontSize: 11.5, marginTop: 2 }}>
        If you were told you have access and this is unexpected, this is what the server
        decided for the account shown above — nothing else on your screen changed.
      </span>
    </div>
  );
}
