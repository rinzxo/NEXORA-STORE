"use client";

import { useState } from "react";
import type { DeliveredAccount, DeliveredCredential } from "@/lib/types";

type ParsedAccessDetails = {
  primaryIdentifier: string | null;
  password: string | null;
  inviteLink: string | null;
  sourceLabel: string | null;
  username: string | null;
  email: string | null;
  description: string | null;
  soldAt: string | null;
  secondaryLines: string[];
  rawText: string;
};

function prettifyProductLabel(value: string) {
  return value
    .split(/[-_]/g)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function normalizeRawLines(value: string) {
  return value
    .split(/\r?\n/g)
    .map((line) => line.trim())
    .filter(Boolean);
}

function extractEmailLikeValue(value: string) {
  return value.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] ?? null;
}

function cleanSourceLabel(value: string) {
  return value.replace(/[\[\]()]/g, " ").replace(/\s+/g, " ").trim() || null;
}

function cleanPasswordValue(value: string) {
  return value
    .replace(/^(password|pass|pw)\s*[:=|/-]+\s*/i, "")
    .replace(/^\s+|\s+$/g, "");
}

function trimLeadingSeparators(value: string) {
  return value.replace(/^[\s|;,:\-=/\\]+/, "").trim();
}

function splitLineAtFirstSeparator(value: string) {
  const separatorMatch = value.match(/\s*(\||;|,|\/{1,2}|\\|-|:|={1,2})\s*/);
  if (!separatorMatch || separatorMatch.index == null) {
    return null;
  }

  const left = value.slice(0, separatorMatch.index).trim();
  const right = value.slice(separatorMatch.index + separatorMatch[0].length).trim();
  if (!left || !right) {
    return null;
  }

  return { left, right };
}

function parsePrimaryLine(line: string) {
  const emailValue = extractEmailLikeValue(line);
  if (emailValue) {
    const emailIndex = line.indexOf(emailValue);
    const prefix = cleanSourceLabel(line.slice(0, emailIndex));
    const trailingPart = trimLeadingSeparators(line.slice(emailIndex + emailValue.length));

    return {
      identifier: emailValue,
      password: trailingPart || null,
      sourceLabel: prefix,
    };
  }

  const splitPair = splitLineAtFirstSeparator(line);
  if (splitPair) {
    return {
      identifier: splitPair.left,
      password: splitPair.right,
      sourceLabel: null,
    };
  }

  return {
    identifier: line.trim() || null,
    password: null,
    sourceLabel: null,
  };
}

function parseDeliveredAccount(rawValue: string): ParsedAccessDetails {
  const normalizedLines = normalizeRawLines(rawValue);
  const rawText = normalizedLines.join("\n");

  let primaryIdentifier: string | null = null;
  let password: string | null = null;
  let inviteLink: string | null = null;
  let sourceLabel: string | null = null;
  let username: string | null = null;
  let email: string | null = null;
  let description: string | null = null;
  let soldAt: string | null = null;
  const secondaryLines: string[] = [];
  const structuredFields = new Map<string, string>();

  for (const line of normalizedLines) {
    const labelMatch = line.match(/^([a-zA-Z\s/_-]+)\s*:\s*(.+)$/);
    if (!labelMatch) {
      continue;
    }

    structuredFields.set(labelMatch[1].trim().toLowerCase(), labelMatch[2].trim());
  }

  if (structuredFields.size > 0) {
    username = structuredFields.get("username") ?? null;
    email =
      structuredFields.get("email") ??
      structuredFields.get("email / username") ??
      structuredFields.get("email/username") ??
      null;
    password = structuredFields.get("password")
      ? cleanPasswordValue(structuredFields.get("password") ?? "")
      : null;
    inviteLink =
      structuredFields.get("link invite") ??
      structuredFields.get("invite link") ??
      structuredFields.get("invite") ??
      null;
    description = structuredFields.get("deskripsi") ?? structuredFields.get("description") ?? null;
    soldAt =
      structuredFields.get("tanggal referensi") ??
      structuredFields.get("tanggal terjual") ??
      structuredFields.get("sold at") ??
      null;
    primaryIdentifier = username ?? email ?? null;

    const handledLabels = new Set([
      "username",
      "email",
      "email / username",
      "email/username",
      "password",
      "link invite",
      "invite link",
      "invite",
      "deskripsi",
      "description",
      "tanggal referensi",
      "tanggal terjual",
      "sold at",
    ]);

    for (const [label, value] of structuredFields.entries()) {
      if (!handledLabels.has(label)) {
        secondaryLines.push(`${label}: ${value}`);
      }
    }
  }

  const firstStructuredLine = normalizedLines[0] ? parsePrimaryLine(normalizedLines[0]) : null;

  if (!primaryIdentifier && firstStructuredLine) {
    primaryIdentifier = firstStructuredLine.identifier;
    password = firstStructuredLine.password ? cleanPasswordValue(firstStructuredLine.password) : null;
    sourceLabel = firstStructuredLine.sourceLabel;
    email = extractEmailLikeValue(primaryIdentifier ?? "");
    username = email ? null : primaryIdentifier;
  }

  if (structuredFields.size === 0) {
    for (let index = 1; index < normalizedLines.length; index += 1) {
      const line = normalizedLines[index];
      if (!line) {
        continue;
      }

      if (!password) {
        password = cleanPasswordValue(line);
        continue;
      }

      secondaryLines.push(line);
    }
  }

  return {
    primaryIdentifier,
    password,
    inviteLink,
    sourceLabel,
    username,
    email,
    description,
    soldAt,
    secondaryLines,
    rawText,
  };
}

function DetailRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      className="theme-access-field rounded-2xl border px-4 py-3 text-left transition"
      title={`Klik untuk salin ${label.toLowerCase()}`}
    >
      <div className="flex items-center justify-between gap-3">
        <p className="theme-access-field-label text-[11px] font-semibold uppercase tracking-[0.16em]">{label}</p>
        <span className="theme-access-field-action text-[11px] font-semibold uppercase tracking-[0.14em]">
          {copied ? "Tersalin" : "Klik salin"}
        </span>
      </div>
      <p className="theme-access-field-value mt-1 break-all text-sm font-bold">{value}</p>
    </button>
  );
}

export function AccountAccessCard({
  productId,
  productName,
  deliveredAccount,
  deliveredCredential,
}: {
  productId: string;
  productName?: string;
  deliveredAccount?: DeliveredAccount;
  deliveredCredential?: DeliveredCredential;
}) {
  const productLabel = productName || prettifyProductLabel(productId);

  if (deliveredCredential) {
    return (
      <div className="theme-access-card min-w-0 rounded-[20px] border p-4 text-sm shadow-sm">
        <div className="flex items-center gap-2 font-bold">
          <span className="theme-access-product-label inline-flex rounded-full px-3 py-1 text-[11px] uppercase tracking-[0.16em]">
            {productLabel}
          </span>
        </div>
        <p className="theme-access-copy mt-3 text-sm">Informasi akun telah tersedia dan siap digunakan.</p>
        <div className="mt-4 grid gap-3">
        {deliveredCredential.username ? (
          <DetailRow label="Username" value={deliveredCredential.username} />
        ) : null}
          {deliveredCredential.email ? (
            <DetailRow
              label={deliveredCredential.username ? "Email" : "Email / Username"}
              value={deliveredCredential.email}
            />
          ) : null}
          {deliveredCredential.password ? (
            <DetailRow label="Password" value={deliveredCredential.password} />
          ) : null}
          {deliveredCredential.inviteLink ? (
            <DetailRow label="Link Invite" value={deliveredCredential.inviteLink} />
          ) : null}
          {deliveredCredential.description ? (
            <DetailRow label="Deskripsi" value={deliveredCredential.description} />
          ) : null}
          {deliveredCredential.soldAt ? (
            <DetailRow label="Tanggal Referensi" value={deliveredCredential.soldAt} />
          ) : null}
        </div>
      </div>
    );
  }

  if (!deliveredAccount) {
    return null;
  }

  const parsed = parseDeliveredAccount(deliveredAccount.account);
  const extraDetails = parsed.secondaryLines.filter(
    (line) => line !== parsed.primaryIdentifier && line !== parsed.password && line !== parsed.sourceLabel,
  );

  return (
    <div className="theme-access-card min-w-0 rounded-[20px] border p-4 text-sm shadow-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="theme-access-product-label inline-flex rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-[0.16em]">
          {productLabel}
        </span>
        {parsed.sourceLabel ? (
          <span className="theme-access-source-label inline-flex rounded-full border px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em]">
            {parsed.sourceLabel}
          </span>
        ) : null}
      </div>

      <p className="theme-access-copy mt-3 text-sm">Informasi akses akun kami susun ulang agar lebih jelas dan nyaman dibaca.</p>

      <div className="mt-4 grid gap-3">
        {parsed.username ? <DetailRow label="Username" value={parsed.username} /> : null}
        {parsed.email ? (
          <DetailRow label={parsed.username ? "Email" : "Email / Username"} value={parsed.email} />
        ) : parsed.primaryIdentifier ? (
          <DetailRow label="Email / Username" value={parsed.primaryIdentifier} />
        ) : null}
        {parsed.password ? <DetailRow label="Password" value={parsed.password} /> : null}
        {parsed.inviteLink ? <DetailRow label="Link Invite" value={parsed.inviteLink} /> : null}
        {parsed.description ? <DetailRow label="Deskripsi" value={parsed.description} /> : null}
        {parsed.soldAt ? <DetailRow label="Tanggal Referensi" value={parsed.soldAt} /> : null}
        {extraDetails.map((line, index) => (
          <DetailRow key={`${productId}-extra-${index}`} label={`Informasi Tambahan ${index + 1}`} value={line} />
        ))}
      </div>

      {parsed.rawText ? (
        <div className="theme-access-raw mt-4 rounded-2xl border border-dashed px-4 py-3">
          <p className="theme-access-field-label text-[11px] font-semibold uppercase tracking-[0.16em]">Rincian Lengkap</p>
          <p className="theme-access-copy mt-2 whitespace-pre-wrap break-words text-sm">{parsed.rawText}</p>
        </div>
      ) : null}
    </div>
  );
}
