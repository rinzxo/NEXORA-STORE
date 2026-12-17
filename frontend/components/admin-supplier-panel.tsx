"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowsClockwise,
  CheckCircle,
  DownloadSimple,
  Lightning,
  MagnifyingGlass,
  PencilSimple,
  PlugsConnected,
  Plus,
  Trash,
  WarningCircle,
} from "@phosphor-icons/react";
import {
  deleteExternalSupplier,
  getExternalSupplierProducts,
  getExternalSuppliers,
  importExternalSupplierProduct,
  saveExternalSupplier,
  testExternalSupplier,
} from "@/lib/api";
import type {
  ExternalSupplierProduct,
  ExternalSupplierProvider,
  ExternalSupplierPublicConfig,
  StoreMode,
} from "@/lib/types";
import { formatCurrency } from "@/lib/utils";

const PROVIDER_PRESETS: Record<
  ExternalSupplierProvider,
  { label: string; defaultBaseUrl: string; hint: string; needsUserId: boolean }
> = {
  rofers: {
    label: "Rofers Reseller API",
    defaultBaseUrl: "https://rofers.rinzgroup.web.id/v1/reseller",
    hint: "Menggunakan header x-api-key. Order langsung memotong saldo deposit Rofers dan mengirim akun otomatis.",
    needsUserId: false,
  },
  preflix: {
    label: "Preflix H2H API",
    defaultBaseUrl: "https://h2h.preflix.my.id/app/",
    hint: "Menggunakan id_user & key_user dari aplikasi Preflix > Mitra API. Serial number otomatis dikirim ke pembeli.",
    needsUserId: true,
  },
  vipsupply: {
    label: "VIP Supply API",
    defaultBaseUrl: "https://vipsupply.my.id",
    hint: "Menggunakan Authorization Bearer API Key.",
    needsUserId: false,
  },
};

const CLIENT_CACHE_TTL_MS = 5 * 60 * 1000;
const suppliersListCache = new Map<
  StoreMode,
  { fetchedAt: number; suppliers: ExternalSupplierPublicConfig[] }
>();
const supplierCatalogClientCache = new Map<
  string,
  { fetchedAt: number; products: ExternalSupplierProduct[] }
>();

export function AdminSupplierPanel({
  mode = "production",
  canManage = true,
}: {
  mode?: StoreMode;
  canManage?: boolean;
}) {
  const cachedSuppliers = suppliersListCache.get(mode);
  const [suppliers, setSuppliers] = useState<ExternalSupplierPublicConfig[]>(
    cachedSuppliers?.suppliers ?? [],
  );
  const [isLoading, setIsLoading] = useState(!cachedSuppliers);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [provider, setProvider] = useState<ExternalSupplierProvider>("rofers");
  const [name, setName] = useState("");
  const [baseUrl, setBaseUrl] = useState(PROVIDER_PRESETS.rofers.defaultBaseUrl);
  const [apiKey, setApiKey] = useState("");
  const [userId, setUserId] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const [testingId, setTestingId] = useState<string | null>(null);
  const [activeCatalogSupplier, setActiveCatalogSupplier] = useState<ExternalSupplierPublicConfig | null>(null);
  const [catalogProducts, setCatalogProducts] = useState<ExternalSupplierProduct[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogSearch, setCatalogSearch] = useState("");
  const [markupDrafts, setMarkupDrafts] = useState<Record<string, string>>({});
  const [importingSku, setImportingSku] = useState<string | null>(null);
  const [importedSkus, setImportedSkus] = useState<Record<string, true>>({});

  const loadSuppliers = useCallback(async (force = false) => {
    const cached = suppliersListCache.get(mode);
    if (!force && cached && Date.now() - cached.fetchedAt < CLIENT_CACHE_TTL_MS) {
      setSuppliers(cached.suppliers);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    try {
      const res = await getExternalSuppliers(mode);
      const next = res.suppliers ?? [];
      suppliersListCache.set(mode, { fetchedAt: Date.now(), suppliers: next });
      setSuppliers(next);
    } catch (err) {
      setFeedback({
        tone: "error",
        text: err instanceof Error ? err.message : "Gagal memuat daftar supplier API.",
      });
    } finally {
      setIsLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    void loadSuppliers(false);
  }, [loadSuppliers]);

  const filteredCatalogProducts = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return catalogProducts;
    return catalogProducts.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q),
    );
  }, [catalogProducts, catalogSearch]);

  function openNewForm(selectedProvider: ExternalSupplierProvider = "rofers") {
    setEditingId(null);
    setProvider(selectedProvider);
    setName(PROVIDER_PRESETS[selectedProvider].label);
    setBaseUrl(PROVIDER_PRESETS[selectedProvider].defaultBaseUrl);
    setApiKey("");
    setUserId("");
    setEnabled(true);
    setShowForm(true);
    setFeedback(null);
  }

  function openEditForm(supplier: ExternalSupplierPublicConfig) {
    setEditingId(supplier.id);
    setProvider(supplier.provider);
    setName(supplier.name);
    setBaseUrl(supplier.baseUrl);
    setApiKey("");
    setUserId(supplier.userId ?? "");
    setEnabled(supplier.enabled);
    setShowForm(true);
    setFeedback(null);
  }

  async function handleSaveSupplier(event: React.FormEvent) {
    event.preventDefault();
    setIsSaving(true);
    setFeedback(null);
    try {
      const res = await saveExternalSupplier(
        {
          id: editingId ?? undefined,
          name: name.trim(),
          provider,
          baseUrl: baseUrl.trim(),
          apiKey: apiKey.trim() || undefined,
          userId: PROVIDER_PRESETS[provider].needsUserId ? userId.trim() : null,
          enabled,
        },
        mode,
      );
      suppliersListCache.set(mode, { fetchedAt: Date.now(), suppliers: res.suppliers });
      setSuppliers(res.suppliers);
      setShowForm(false);
      setEditingId(null);
      setApiKey("");
      setFeedback({ tone: "success", text: `Koneksi API "${res.supplier.name}" berhasil disimpan.` });
    } catch (err) {
      setFeedback({
        tone: "error",
        text: err instanceof Error ? err.message : "Gagal menyimpan koneksi API.",
      });
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDeleteSupplier(supplier: ExternalSupplierPublicConfig) {
    if (!window.confirm(`Hapus koneksi API "${supplier.name}"?`)) return;
    setFeedback(null);
    try {
      const res = await deleteExternalSupplier(supplier.id, mode);
      suppliersListCache.set(mode, { fetchedAt: Date.now(), suppliers: res.suppliers });
      setSuppliers(res.suppliers);
      if (activeCatalogSupplier?.id === supplier.id) {
        setActiveCatalogSupplier(null);
        setCatalogProducts([]);
      }
      setFeedback({ tone: "success", text: `Koneksi "${supplier.name}" dihapus.` });
    } catch (err) {
      setFeedback({
        tone: "error",
        text: err instanceof Error ? err.message : "Gagal menghapus koneksi API.",
      });
    }
  }

  async function handleTestSupplier(supplier: ExternalSupplierPublicConfig) {
    setTestingId(supplier.id);
    setFeedback(null);
    try {
      const res = await testExternalSupplier(supplier.id, mode);
      const extra =
        typeof res.balance === "number"
          ? ` Saldo deposit: ${formatCurrency(res.balance)}.`
          : typeof res.productCount === "number"
            ? ` (${res.productCount} produk siap jual).`
            : "";
      setFeedback({ tone: "success", text: `${supplier.name}: ${res.message}${extra}` });
    } catch (err) {
      setFeedback({
        tone: "error",
        text: `${supplier.name}: ${err instanceof Error ? err.message : "Tes koneksi gagal."}`,
      });
    } finally {
      setTestingId(null);
    }
  }

  async function handleLoadSupplierCatalog(
    supplier: ExternalSupplierPublicConfig,
    forceRefresh = false,
  ) {
    setActiveCatalogSupplier(supplier);
    setCatalogSearch("");
    const cacheKey = `${mode}:${supplier.id}`;
    const cached = supplierCatalogClientCache.get(cacheKey);
    if (!forceRefresh && cached && Date.now() - cached.fetchedAt < CLIENT_CACHE_TTL_MS) {
      setCatalogProducts(cached.products);
      setCatalogLoading(false);
      return;
    }

    setCatalogLoading(true);
    setFeedback(null);
    try {
      const res = await getExternalSupplierProducts(supplier.id, "", mode, {
        refresh: forceRefresh,
      });
      const items = res.products ?? [];
      supplierCatalogClientCache.set(cacheKey, { fetchedAt: Date.now(), products: items });
      setCatalogProducts(items);
    } catch (err) {
      setCatalogProducts([]);
      setFeedback({
        tone: "error",
        text: err instanceof Error ? err.message : "Gagal mengambil produk dari supplier.",
      });
    } finally {
      setCatalogLoading(false);
    }
  }

  async function handleImportProduct(item: ExternalSupplierProduct) {
    if (!activeCatalogSupplier) return;
    const defaultSell = item.price > 0 ? item.price + 2000 : 10000;
    const sellPrice = Math.max(1000, Math.round(Number(markupDrafts[item.id] ?? defaultSell) || defaultSell));
    setImportingSku(item.id);
    setFeedback(null);
    try {
      const res = await importExternalSupplierProduct(
        activeCatalogSupplier.id,
        {
          apiProductId: item.id,
          name: item.name,
          category: item.category,
          costPrice: item.price,
          price: sellPrice,
          stock: item.stock,
        },
        mode,
      );
      setImportedSkus((prev) => ({ ...prev, [item.id]: true }));
      setFeedback({
        tone: "success",
        text: `${item.name} berhasil ${res.updated ? "diperbarui" : "diimport"} ke katalog Nexora (Harga jual ${formatCurrency(sellPrice)}).`,
      });
    } catch (err) {
      setFeedback({
        tone: "error",
        text: err instanceof Error ? err.message : "Gagal import produk supplier.",
      });
    } finally {
      setImportingSku(null);
    }
  }

  return (
    <div className="admin-native-surface rounded-2xl border border-white/10 bg-[#121216] p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-red-500/30 bg-red-600/15 text-red-400">
            <PlugsConnected aria-hidden="true" weight="duotone" className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white sm:text-lg">Stok Eksternal (Supplier API H2H)</h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Hubungkan API Rofers Reseller atau Preflix H2H langsung dari sini untuk tarik produk & pengiriman akun otomatis saat lunas.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadSuppliers(true)}
            className="admin-native-surface inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/10 bg-[#18181f] px-3 text-xs font-semibold text-zinc-300 transition hover:border-white/20 hover:text-white"
          >
            <ArrowsClockwise aria-hidden="true" weight="bold" className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
          {canManage ? (
            <button
              type="button"
              onClick={() => openNewForm("rofers")}
              className="admin-native-surface inline-flex h-9 items-center gap-1.5 rounded-xl bg-red-600 px-3.5 text-xs font-bold text-white transition hover:bg-red-500"
            >
              <Plus aria-hidden="true" weight="bold" className="h-3.5 w-3.5" />
              <span>Tambah API Supplier</span>
            </button>
          ) : null}
        </div>
      </div>

      {feedback ? (
        <div
          className={`admin-native-surface mt-4 flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
            feedback.tone === "success"
              ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200"
              : "border-red-500/35 bg-red-500/10 text-red-200"
          }`}
        >
          {feedback.tone === "success" ? (
            <CheckCircle aria-hidden="true" weight="fill" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          ) : (
            <WarningCircle aria-hidden="true" weight="fill" className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
          )}
          <span>{feedback.text}</span>
        </div>
      ) : null}

      {/* Add / Edit Supplier Form */}
      {showForm && canManage ? (
        <form
          onSubmit={(e) => void handleSaveSupplier(e)}
          className="admin-native-surface mt-4 rounded-xl border border-white/15 bg-[#18181f] p-4 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-bold text-white">
              {editingId ? "Edit Koneksi API Supplier" : "Tambah Koneksi API Supplier Baru"}
            </p>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="text-xs font-semibold text-zinc-400 hover:text-white"
            >
              Batal
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            {(["rofers", "preflix", "vipsupply"] as const).map((key) => {
              const active = provider === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setProvider(key);
                    if (!editingId) {
                      setName(PROVIDER_PRESETS[key].label);
                      setBaseUrl(PROVIDER_PRESETS[key].defaultBaseUrl);
                    }
                  }}
                  className={`admin-native-surface rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition ${
                    active
                      ? "border-red-500/50 bg-red-600/20 text-white"
                      : "border-white/10 bg-[#121216] text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {PROVIDER_PRESETS[key].label}
                </button>
              );
            })}
          </div>

          <p className="text-xs text-zinc-400">{PROVIDER_PRESETS[provider].hint}</p>

          <div className="grid gap-3 md:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-zinc-300">Nama Koneksi</span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Misal: Rofers Utama / Preflix H2H"
                className="admin-native-surface h-10 w-full rounded-xl border border-white/15 bg-[#0e0e13] px-3 text-sm text-white outline-none focus:border-red-500/60"
              />
            </label>

            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-zinc-300">Base URL API</span>
              <input
                type="url"
                required
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                className="admin-native-surface h-10 w-full rounded-xl border border-white/15 bg-[#0e0e13] px-3 text-sm text-white outline-none focus:border-red-500/60"
              />
            </label>

            {PROVIDER_PRESETS[provider].needsUserId ? (
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-zinc-300">ID User Preflix (id_user)</span>
                <input
                  type="text"
                  required
                  value={userId}
                  onChange={(e) => setUserId(e.target.value)}
                  placeholder="Contoh: AklM"
                  className="admin-native-surface h-10 w-full rounded-xl border border-white/15 bg-[#0e0e13] px-3 text-sm text-white outline-none focus:border-red-500/60"
                />
              </label>
            ) : null}

            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-zinc-300">
                API Key {provider === "preflix" ? "(key_user)" : "(x-api-key)"}
                {editingId ? " (kosongkan jika tidak diubah)" : ""}
              </span>
              <input
                type="password"
                required={!editingId}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={editingId ? "•••••••• (tetap pakai key lama)" : "Tempel API Key supplier"}
                className="admin-native-surface h-10 w-full rounded-xl border border-white/15 bg-[#0e0e13] px-3 text-sm text-white outline-none focus:border-red-500/60"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-300">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-white/20 text-red-600 focus:ring-red-500"
              />
              Aktifkan koneksi ini untuk pemenuhan stok otomatis
            </label>

            <button
              type="submit"
              disabled={isSaving}
              className="admin-native-surface inline-flex h-10 items-center rounded-xl bg-red-600 px-5 text-xs font-bold text-white transition hover:bg-red-500 disabled:opacity-60"
            >
              {isSaving ? "Menyimpan..." : editingId ? "Simpan Perubahan" : "Simpan Koneksi API"}
            </button>
          </div>
        </form>
      ) : null}

      {/* Configured Suppliers List */}
      <div className="mt-4">
        {isLoading ? (
          <p className="py-4 text-xs text-zinc-500">Memuat daftar API supplier...</p>
        ) : suppliers.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/15 bg-[#0e0e13] p-5 text-center">
            <p className="text-sm font-semibold text-zinc-200">Belum ada koneksi Supplier API</p>
            <p className="mt-1 text-xs text-zinc-500">
              Klik &ldquo;Tambah API Supplier&rdquo; untuk menghubungkan Rofers Reseller API atau Preflix H2H API.
            </p>
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {suppliers.map((sup) => (
              <div
                key={sup.id}
                className="admin-native-surface flex flex-col justify-between gap-3 rounded-xl border border-white/10 bg-[#18181f] p-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded-md border border-red-500/35 bg-red-600/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-red-300">
                        {sup.provider}
                      </span>
                      <p className="text-sm font-bold text-white">{sup.name}</p>
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        sup.enabled
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-zinc-700/40 text-zinc-400"
                      }`}
                    >
                      {sup.enabled ? "Aktif" : "Nonaktif"}
                    </span>
                  </div>
                  <p className="mt-1.5 truncate text-xs text-zinc-400">{sup.baseUrl}</p>
                  <p className="mt-1 text-[11px] text-zinc-500">
                    Key: <span className="font-mono text-zinc-300">{sup.apiKeyPreview || "-"}</span>
                    {sup.userId ? ` · User ID: ${sup.userId}` : ""}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
                  <button
                    type="button"
                    disabled={testingId === sup.id}
                    onClick={() => void handleTestSupplier(sup)}
                    className="admin-native-surface inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/15 bg-[#121216] px-2.5 text-xs font-semibold text-zinc-200 transition hover:border-white/25 hover:text-white disabled:opacity-60"
                  >
                    <Lightning aria-hidden="true" weight="duotone" className="h-3.5 w-3.5 text-amber-400" />
                    <span>{testingId === sup.id ? "Mengetes..." : "Tes & Saldo"}</span>
                  </button>

                  {sup.provider !== "vipsupply" ? (
                    <button
                      type="button"
                      onClick={() => void handleLoadSupplierCatalog(sup, false)}
                      className="admin-native-surface inline-flex h-8 items-center gap-1.5 rounded-lg bg-red-600/20 border border-red-500/35 px-2.5 text-xs font-semibold text-red-200 transition hover:bg-red-600/30 hover:text-white"
                    >
                      <DownloadSimple aria-hidden="true" weight="bold" className="h-3.5 w-3.5" />
                      <span>Ambil Produk & Stok</span>
                    </button>
                  ) : null}

                  {canManage ? (
                    <>
                      <button
                        type="button"
                        onClick={() => openEditForm(sup)}
                        className="admin-native-surface ml-auto inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#121216] text-zinc-400 hover:text-white"
                        aria-label={`Edit ${sup.name}`}
                      >
                        <PencilSimple aria-hidden="true" className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteSupplier(sup)}
                        className="admin-native-surface inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-500/25 bg-red-500/10 text-red-300 hover:bg-red-500/20"
                        aria-label={`Hapus ${sup.name}`}
                      >
                        <Trash aria-hidden="true" className="h-3.5 w-3.5" />
                      </button>
                    </>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Live Supplier Catalog Browser & 1-Click Import */}
      {activeCatalogSupplier ? (
        <div className="admin-native-surface mt-5 rounded-xl border border-white/15 bg-[#0e0e13] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
            <div>
              <p className="text-sm font-bold text-white">
                Katalog Live: {activeCatalogSupplier.name}
              </p>
              <p className="text-xs text-zinc-400">
                Atur harga jual lalu klik Import untuk menautkan produk ini ke Nexora (stok & pengiriman otomatis).
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative">
                <MagnifyingGlass
                  aria-hidden="true"
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500"
                />
                <input
                  type="text"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder="Filter cepat..."
                  className="admin-native-surface h-8 w-44 rounded-lg border border-white/15 bg-[#121216] pl-8 pr-2.5 text-xs text-white outline-none focus:border-red-500/60"
                />
              </div>
              <button
                type="button"
                disabled={catalogLoading}
                onClick={() => void handleLoadSupplierCatalog(activeCatalogSupplier, true)}
                className="admin-native-surface inline-flex h-8 items-center gap-1 rounded-lg border border-white/15 bg-[#18181f] px-2.5 text-xs font-semibold text-zinc-200 hover:text-white disabled:opacity-60"
                title="Ambil ulang stok terbaru dari server supplier"
              >
                <ArrowsClockwise aria-hidden="true" className={`h-3.5 w-3.5 ${catalogLoading ? "animate-spin" : ""}`} />
                <span>Sync Stok</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveCatalogSupplier(null)}
                className="text-xs font-semibold text-zinc-400 hover:text-white"
              >
                Tutup
              </button>
            </div>
          </div>

          {catalogLoading ? (
            <p className="py-6 text-center text-xs text-zinc-400">Mengambil daftar produk & stok live...</p>
          ) : filteredCatalogProducts.length === 0 ? (
            <p className="py-6 text-center text-xs text-zinc-500">Tidak ada produk yang ditemukan.</p>
          ) : (
            <div className="mt-3 max-h-[26rem] space-y-2 overflow-y-auto pr-1">
              {filteredCatalogProducts.map((item) => {
                const defaultSell = item.price > 0 ? item.price + 2000 : 10000;
                const sellVal = markupDrafts[item.id] ?? String(defaultSell);
                const isImported = Boolean(importedSkus[item.id]);
                return (
                  <div
                    key={item.id}
                    className="admin-native-surface flex flex-col gap-3 rounded-xl border border-white/10 bg-[#121216] p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-white">{item.name}</p>
                      <p className="mt-0.5 text-xs text-zinc-400 tabular-nums">
                        ID: <span className="font-mono text-zinc-300">{item.id}</span> · {item.category} · Modal:{" "}
                        <strong className="text-zinc-200">{formatCurrency(item.price)}</strong> · Stok:{" "}
                        <strong className={item.stock > 0 ? "text-emerald-400" : "text-red-400"}>
                          {item.stock}
                        </strong>
                      </p>
                    </div>
                    {canManage ? (
                      <div className="flex shrink-0 items-center gap-2">
                        <input
                          type="number"
                          min={1000}
                          value={sellVal}
                          onChange={(e) =>
                            setMarkupDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                          }
                          aria-label={`Harga jual ${item.name}`}
                          className="admin-native-surface h-8 w-28 rounded-lg border border-white/15 bg-[#0e0e13] px-2.5 text-xs font-semibold tabular-nums text-white outline-none focus:border-red-500/60"
                        />
                        <button
                          type="button"
                          disabled={importingSku === item.id}
                          onClick={() => void handleImportProduct(item)}
                          className={`admin-native-surface inline-flex h-8 items-center gap-1 rounded-lg px-3 text-xs font-bold text-white transition disabled:opacity-60 ${
                            isImported
                              ? "border border-emerald-500/40 bg-emerald-600/25 text-emerald-200 hover:bg-emerald-600/35"
                              : "bg-red-600 hover:bg-red-500"
                          }`}
                        >
                          {importingSku === item.id
                            ? "Mengimpor..."
                            : isImported
                              ? "Terimport ✓"
                              : "Import"}
                        </button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

