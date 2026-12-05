export default function AdminSignOut() {
  return <button className="secondary-button" onClick={async () => {
    await fetch("/api/auth/sign-out", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      credentials: "same-origin",
    }).catch(() => null);
    location.assign("/admin/login");
  }}>ログアウト</button>;
}
