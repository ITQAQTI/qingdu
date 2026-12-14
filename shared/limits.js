export const MiB = 1024 * 1024
export const CHUNK = MiB
export const FILE_LIMIT = 50 * MiB
export const MAX_COUNT = 10
export const MAX_TEXT = 20_000
export const HEADER_LIMIT = 96 * 1024
export const WIRE_LIMIT = FILE_LIMIT + HEADER_LIMIT + 4
export const OVERHEAD = 12 + 16
export const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
export const LIFETIMES = [600, 1800, 3600]
export const CODE_LENGTH = 12
export const partSize = (bytes, index) => Math.min(CHUNK, bytes - index * CHUNK)
