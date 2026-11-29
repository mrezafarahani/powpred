import Link from "next/link";

export default function NotFound() {
  return (
    <>
      <header className="hero">
        <div className="hero-inner container">
          <div className="hero-bar">
            <Link href="/" className="brand">
              PowPred
            </Link>
          </div>
          <h1 className="hero-title">Resort not found</h1>
        </div>
      </header>
      <main className="container body">
        <div className="card">
          <p style={{ margin: 0 }}>
            We track Park City, Vail, Northstar, Heavenly and Mammoth. <Link href="/">See all resorts</Link>.
          </p>
        </div>
      </main>
    </>
  );
}
