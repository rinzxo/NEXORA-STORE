import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";

export const metadata: Metadata = {
  title: "Kebijakan Privasi",
  description:
    "Kebijakan Privasi Nexora Store menjelaskan cara data pelanggan dikumpulkan, digunakan, dilindungi, dan dibagikan untuk kebutuhan transaksi digital.",
  alternates: {
    canonical: "/privacy-policy",
  },
};

const privacySections = [
  {
    id: "informasi-yang-dikumpulkan",
    title: "A. Informasi yang Kami Kumpulkan",
    body:
      "Kami mengumpulkan informasi yang Anda berikan secara langsung saat melakukan transaksi atau menggunakan layanan kami, meliputi:",
    items: [
      "Informasi kontak seperti nama, alamat email, dan nomor WhatsApp atau telepon. Data ini digunakan untuk pengiriman otomatis detail akun digital dan notifikasi transaksi.",
      "Data transaksi seperti detail produk yang dibeli, metode pembayaran yang dipilih, serta bukti pembayaran jika menggunakan sistem verifikasi manual. Kami tidak pernah menyimpan data kredensial atau informasi sensitif dari payment gateway Anda.",
      "Data teknis otomatis seperti alamat IP, jenis perangkat, tipe browser, dan catatan aktivitas server untuk kebutuhan keamanan sistem dan optimalisasi performa website.",
    ],
  },
  {
    id: "penggunaan-informasi",
    title: "B. Penggunaan Informasi Anda",
    orderedItems: [
      "Memproses transaksi Anda dan mengirimkan detail akun digital secara otomatis ke dashboard, email, atau WhatsApp Anda.",
      "Memvalidasi pembayaran secara instan melalui integrasi sistem payment gateway pihak ketiga atau webhook.",
      "Memberikan layanan bantuan pelanggan jika terjadi kendala teknis pada pesanan Anda.",
      "Mencegah aktivitas ilegal, fraud, atau akses tidak sah yang dapat merugikan ekosistem Nexora Store.",
    ],
  },
  {
    id: "pengungkapan-pihak-ketiga",
    title: "C. Pengungkapan Informasi kepada Pihak Ketiga",
    body:
      "Kami tidak akan menjual, menyewakan, atau menyebarkan data pribadi Anda kepada pihak luar. Data Anda hanya dibagikan kepada mitra pihak ketiga yang terintegrasi demi kelancaran operasional layanan kami, yaitu:",
    items: [
      "Penyedia payment gateway untuk memproses dan memvalidasi pembayaran Anda secara aman.",
      "Penyedia API notifikasi untuk mengirimkan resi, invoice, dan detail akun otomatis melalui WhatsApp atau email.",
      "Otoritas hukum jika diwajibkan oleh undang-undang dan hukum yang berlaku di Republik Indonesia.",
    ],
  },
  {
    id: "keamanan-data",
    title: "D. Keamanan Data",
    body:
      "Kami menerapkan standar keamanan enkripsi dan pengamanan server yang ketat untuk melindungi data Anda dari akses yang tidak sah. Namun, tidak ada metode transmisi data melalui internet yang 100% aman. Pengguna bertanggung jawab penuh untuk menjaga kerahasiaan data akun dan tautan akses pribadi masing-masing.",
  },
  {
    id: "perubahan-kebijakan",
    title: "E. Perubahan Kebijakan Privasi",
    body:
      "Nexora Store berhak untuk memperbarui Kebijakan Privasi ini kapan saja. Perubahan akan langsung efektif setelah diterbitkan di halaman ini. Kami menyarankan Anda untuk memeriksa halaman ini secara berkala.",
  },
] as const;

export default function PrivacyPolicyRoute() {
  return (
    <LegalPage
      title="Kebijakan Privasi"
      description="Selamat datang di Nexora Store. Kami menghargai privasi Anda dan berkomitmen untuk melindungi data pribadi pengguna saat menggunakan platform nexora.store."
      updatedAt="24 Mei 2026"
      documentType="privacy"
      sections={privacySections}
    />
  );
}
