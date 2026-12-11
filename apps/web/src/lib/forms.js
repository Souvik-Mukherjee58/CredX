// Form submission state shared by the pages (no form library: react-hook-form is outside this run's list).
import { useState } from 'react';

export const formValues = (e) => Object.fromEntries(new FormData(e.currentTarget).entries());

export function useSubmit(fn) {
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const onSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await fn(formValues(e));
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return { error, busy, onSubmit, setError };
}
