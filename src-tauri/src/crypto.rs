//! Passphrase-based age encryption shared by the credential file store
//! (PR#2) and .otlog session files (PR#7, D-010).

use std::io::{Read, Write};

use age::secrecy::SecretString;

use crate::error::{AppError, AppResult};

/// age binary header, used to sniff whether a file needs a passphrase.
pub const AGE_MAGIC: &[u8] = b"age-encryption.org/v1";

pub fn is_age_encrypted(bytes: &[u8]) -> bool {
    bytes.starts_with(AGE_MAGIC)
}

pub fn encrypt(plaintext: &[u8], passphrase: &str) -> AppResult<Vec<u8>> {
    let encryptor =
        age::Encryptor::with_user_passphrase(SecretString::from(passphrase.to_string()));
    let mut output = vec![];
    let mut writer = encryptor
        .wrap_output(&mut output)
        .map_err(|e| AppError::Crypto(format!("age encrypt init: {e}")))?;
    writer
        .write_all(plaintext)
        .map_err(|e| AppError::Crypto(format!("age write: {e}")))?;
    writer
        .finish()
        .map_err(|e| AppError::Crypto(format!("age finish: {e}")))?;
    Ok(output)
}

/// Wrong passphrases surface as `AppError::Crypto`; callers that need a
/// boolean "wrong password" treat that variant as such.
pub fn decrypt(encrypted: &[u8], passphrase: &str) -> AppResult<Vec<u8>> {
    let decryptor = age::Decryptor::new(encrypted)
        .map_err(|e| AppError::Crypto(format!("age decryptor: {e}")))?;
    let identity = age::scrypt::Identity::new(SecretString::from(passphrase.to_string()));
    let mut reader = decryptor
        .decrypt(std::iter::once(&identity as &dyn age::Identity))
        .map_err(|e| AppError::Crypto(format!("age decrypt: {e}")))?;
    let mut output = vec![];
    reader
        .read_to_end(&mut output)
        .map_err(|e| AppError::Crypto(format!("age read: {e}")))?;
    Ok(output)
}
#[cfg(test)]
mod tests {
    use base64::Engine;

    use super::*;

    /// Written by age 0.11.3 (the version every release up to 1.6.0 used)
    /// with the passphrase "fixture-pass", at scrypt work factor 10 so the
    /// test stays fast in a debug build. Credential stores and session
    /// files on disk were made this way, so whatever age this crate moves to
    /// has to keep opening them.
    const AGE_0_11_FILE: &str = "YWdlLWVuY3J5cHRpb24ub3JnL3YxCi0+IHNjcnlwdCAwV1ljbDhFcnRraEpES21tUjJoRjFBIDEwCkpKUEFBcTY2Ni85OENhNlJsTUVUd21waG13UFBacEo0RXBlVktGcHR3OWsKLS0tIFVEWkpDOUc4WFNkWnNwR3dCRmFlWEFEVGRVMzlNTEhxeUsvbUVyZEd5cGMKmuriNr+dRXRPhfltywo6pdVXrZsP2IDShgQOxUuYiUZu0eoa9DjFrsFio1PXEd1djyXuBVA=";

    #[test]
    fn a_file_from_age_0_11_still_opens() {
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(AGE_0_11_FILE)
            .unwrap();
        assert!(is_age_encrypted(&bytes));
        assert_eq!(decrypt(&bytes, "fixture-pass").unwrap(), b"written by age 0.11.3");
        assert!(matches!(decrypt(&bytes, "wrong"), Err(AppError::Crypto(_))));
    }

    #[test]
    fn encrypt_round_trips() {
        let sealed = encrypt(b"hello", "pw").unwrap();
        assert!(is_age_encrypted(&sealed));
        assert_eq!(decrypt(&sealed, "pw").unwrap(), b"hello");
    }
}
