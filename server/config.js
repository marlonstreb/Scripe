// Settings read from the environment.



export const PORT = Number(process.env.PORT || 3000)
export const APP_URL = process.env.APP_URL || `http://localhost:${PORT}`
export const AUTO_SNAPSHOT_MS = 10 * 60 * 1000
export const MAX_AUTO_VERSIONS = 40
