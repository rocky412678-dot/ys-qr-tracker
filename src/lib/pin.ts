import { PIN_STORAGE_KEY } from '../constants/processes'

/** 認証済みPIN本体（process_update で再利用） */
export function getSavedPin(): string | null {
  try {
    const pin = localStorage.getItem(PIN_STORAGE_KEY)
    return pin && pin.length > 0 ? pin : null
  } catch {
    return null
  }
}

export function isPinVerified(): boolean {
  return Boolean(getSavedPin())
}

export function setSavedPin(pin: string): void {
  localStorage.setItem(PIN_STORAGE_KEY, pin)
}

export function clearSavedPin(): void {
  try {
    localStorage.removeItem(PIN_STORAGE_KEY)
  } catch {
    // ignore
  }
}
