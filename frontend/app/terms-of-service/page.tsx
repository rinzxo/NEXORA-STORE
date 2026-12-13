import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";

export const metadata: Metadata = {
  title: "Syarat & Ketentuan Layanan",
  description:
    "Syarat & Ketentuan Layanan Nexora Store berisi aturan transaksi, pembayaran, garansi, refund, anti-fraud, dan penafian pihak ketiga.",
  alternates: {
    canonical: "/terms-of-service",
  },
};

const termsSections = [
  {
    id: "produk-layanan-otomatis",
    title: "A. Ketentuan Produk & Layanan Otomatis",
    orderedItems: [
      "Nexora Store menyediakan produk berupa akun digital dan layanan terkait lainnya yang diproses secara otomatis oleh sistem.",
      "Stok produk yang tertera pada website adalah real-time.",
      "Setelah pembayaran Anda berhasil divalidasi oleh sistem, detail kredensial produk seperti username, password, atau kode akses akan langsung dikirimkan ke kontak atau dashboard akun Anda.",
      "Pembeli wajib segera mengamankan akun yang telah diterima dengan mengubah password, menautkan email pribadi, atau metode pengamanan lainnya yang tersedia pada produk tersebut.",
    ],
  },
  {
    id: "biaya-pembayaran",
    title: "B. Biaya Layanan & Pembayaran",
    orderedItems: [
      "Setiap transaksi yang dilakukan melalui payment gateway dapat dikenakan Biaya Layanan atau Handling Fee. Biaya ini akan diakumulasikan secara otomatis pada total tagihan Anda sebelum melakukan pembayaran.",
      "Pembeli wajib melakukan pembayaran sesuai dengan nominal unik atau instruksi yang tertera pada invoice. Nexora Store tidak bertanggung jawab atas keterlambatan proses otomatisasi jika pembeli salah memasukkan nominal transfer.",
    ],
  },
  {
    id: "garansi-refund",
    title: "C. Kebijakan Garansi & Pengembalian Dana",
    orderedItems: [
      "Garansi terbatas hanya berlaku jika akun yang Anda terima mengalami kendala tidak bisa login atau tidak sesuai deskripsi pada saat pertama kali diterima.",
      "Untuk melakukan klaim, pembeli wajib menyertakan bukti video unboxing atau proses login pertama kali tanpa terputus, tanpa cut, dan tanpa edit sebagai bukti valid.",
      "Nexora Store tidak bertanggung jawab atas segala bentuk pemblokiran, pembatasan, rollback, atau masalah yang terjadi setelah akun berhasil digunakan oleh pembeli, yang diakibatkan oleh pelanggaran ketentuan pihak ketiga atau kesalahan penggunaan oleh pembeli.",
      "Semua pembelian yang telah sukses divalidasi bersifat final. Tidak ada pengembalian dana jika kesalahan dilakukan oleh kelalaian pembeli, termasuk salah memilih produk atau salah memasukkan data.",
    ],
  },
  {
    id: "anti-fraud",
    title: "D. Tindakan Anti-Fraud & Penyalahgunaan",
    orderedItems: [
      "Nexora Store melarang keras segala bentuk tindakan manipulasi pembayaran, chargeback sepihak, atau pemanfaatan celah sistem yang merugikan platform kami.",
      "Jika pembeli terindikasi melakukan tindakan fraud atau penipuan, Nexora Store berhak untuk menonaktifkan layanan, menghapus akun secara permanen, dan membawa kasus tersebut ke jalur hukum yang berlaku.",
    ],
  },
  {
    id: "disclaimer",
    title: "E. Penafian Hubungan Pihak Ketiga",
    body:
      "Nexora Store adalah penyedia layanan mandiri dan tidak terafiliasi resmi dengan developer game, penyedia aplikasi, atau perusahaan pemilik merek dagang mana pun yang produknya dijual di platform ini. Semua hak cipta, merek dagang, dan aset digital adalah milik penuh dari masing-masing pemilik hak cipta resmi.",
  },
] as const;

export default function TermsOfServiceRoute() {
  return (
    <LegalPage
      title="Syarat & Ketentuan Layanan"
      description="Dengan mengakses, mendaftar, atau melakukan transaksi di Nexora Store, Anda dinyatakan telah membaca, memahami, dan menyetujui seluruh ketentuan layanan ini."
      updatedAt="24 Mei 2026"
      documentType="terms"
      sections={termsSections}
    />
  );
}
