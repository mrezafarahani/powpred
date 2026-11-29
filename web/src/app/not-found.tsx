import Link from "next/link";

export default function NotFound() {
  return (
    <div className="card">
      <h1>Resort not found</h1>
      <p className="muted">
        We track Park City, Vail, Northstar, Heavenly and Mammoth. <Link href="/">See all resorts</Link>.
      </p>
    </div>
  );
}
