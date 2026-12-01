/**
 * Claude Code names a project's transcript directory after its absolute path:
 * every UTF-16 code unit outside [A-Za-z0-9] becomes "-". No prefix matching
 * is ever done on slugs (`-home-user-Projects` is a prefix of all of them).
 */
export function slugForPath(absPath: string): string {
  return absPath.replace(/[^A-Za-z0-9]/g, "-");
}
