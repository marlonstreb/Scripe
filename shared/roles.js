// Permission checks and project types, shared by the server (which enforces them)
// and the client (which uses them to show or hide controls).
export const PROJECT_TYPES = ['Feature', 'Short film', 'TV pilot', 'TV episode', 'Web series', 'Other']
export const canEdit = (role) => ['owner', 'coowner', 'editor'].includes(role)
export const canManage = (role) => ['owner', 'coowner'].includes(role)
