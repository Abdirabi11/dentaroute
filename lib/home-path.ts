/**
 * Where "home" is for a signed-in user: clinic owners (ADMIN) start on the
 * Traffic Light Board, everyone else on the Dashboard. Admins can still
 * open the Dashboard from the nav — this only decides the landing page
 * (after login, on `/` and `/login`, and behind the header logo).
 * Dependency-free, so both Server Components and client code can use it.
 */
export function homePathFor(role: string | null | undefined): "/owner" | "/dashboard" {
  return role === "ADMIN" ? "/owner" : "/dashboard";
}
