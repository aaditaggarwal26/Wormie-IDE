import { safeStorage } from 'electron'
import type { PrivateQuestionCrypto } from './store'

// Same policy as the agent API key: encrypt with safeStorage when available, plaintext otherwise.
export const safeStoragePrivateQuestionCrypto: PrivateQuestionCrypto = {
  isAvailable: () => safeStorage.isEncryptionAvailable(),
  encrypt: (plaintext) => safeStorage.encryptString(plaintext).toString('base64'),
  decrypt: (ciphertext) => safeStorage.decryptString(Buffer.from(ciphertext, 'base64'))
}
