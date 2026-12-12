"use client";

import * as React from "react";
import { LogOutIcon, RotateCcwIcon } from "lucide-react";
import { signOut } from "next-auth/react";
import { Button } from "@/components/ui/button";
import styles from "../projects.module.css";

/** Explicit "you're not on this private board" state — no silent bounce. */
export function NoAccessPanel({ email }: { email: string | null | undefined }) {
  return (
    <div className={styles.projNoaccess} role="alert">
      <span className={styles.projNoaccessTitle}>Ce board est privé.</span>
      <span>
        Ta session est connectée en tant que{" "}
        <b style={{ color: "var(--ui-fg-1)" }}>{email ?? "un compte inconnu"}</b>. Projects est
        partagé uniquement entre <b style={{ color: "var(--ui-fg-1)" }}>Leo</b>{" "}
        (leo.lecee@gmail.com / leo@capybaracoffeethailand.com) et{" "}
        <b style={{ color: "var(--ui-fg-1)" }}>Pierre</b>{" "}
        (pierre@capybaracoffeethailand.com).
      </span>
      <span>
        Déconnecte-toi puis reconnecte-toi avec un de ces comptes. Rien d&apos;autre ne change à
        l&apos;écran et rien de ce que tu as fait n&apos;est perdu.
      </span>
      <div style={{ display: "flex", gap: 8, marginTop: 2 }}>
        <Button
          variant="primary"
          size="sm"
          onClick={() => void signOut({ callbackUrl: "/", redirect: true })}
        >
          <LogOutIcon size={13} /> Se déconnecter et changer de compte
        </Button>
        <Button variant="secondary" size="sm" onClick={() => window.location.reload()}>
          <RotateCcwIcon size={13} /> Recharger
        </Button>
      </div>
      <span style={{ fontSize: 11.5, marginTop: 2 }}>
        Si on t&apos;a annoncé un accès et que c&apos;est inattendu : voici la décision du serveur pour
        le compte affiché ci-dessus — rien d&apos;autre à l&apos;écran n&apos;a changé.
      </span>
    </div>
  );
}
