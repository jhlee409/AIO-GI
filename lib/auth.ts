/** Shared administrator directory types; permissions are resolved by the server. */
export interface AdministratorEntry {
    email: string;
    appointedAt: string | null;
    appointedBy: string | null;
}
