/** Claude Code's directory name for a project path: every char outside [A-Za-z0-9] becomes "-". */
export function slugForPath(p: string): string {
  return p.replace(/[^A-Za-z0-9]/g, "-");
}
