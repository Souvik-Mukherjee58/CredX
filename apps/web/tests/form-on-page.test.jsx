// A save that is answered in the moment its page is replaced: React shows the next page first and runs the effects of the
// old one later, and the answer can fall in between.
import { startTransition, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { z } from 'zod';
import { useZodForm } from '../src/hooks/useZodForm.js';

it('an answer that arrives as the next page appears does nothing', async () => {
  let answer;
  const saved = vi.fn();
  let leave;
  function Form() {
    const { submit } = useZodForm(z.object({ name: z.string() }), {
      defaultValues: { name: 'x' },
      onSubmit: () => new Promise((r) => (answer = r)),
      onSaved: saved,
    });
    return <form onSubmit={submit} />;
  }
  function Pages() {
    const [next, setNext] = useState(false);
    leave = () => startTransition(() => setNext(true));
    return next ? <h1>Next</h1> : <Form />;
  }
  globalThis.IS_REACT_ACT_ENVIRONMENT = false; // as in a browser: effects run when React gets to them
  const box = document.body.appendChild(document.createElement('div'));
  const root = createRoot(box);
  root.render(<Pages />);
  await vi.waitFor(() => expect(box.querySelector('form')).not.toBeNull());
  box.querySelector('form').requestSubmit();
  await vi.waitFor(() => expect(answer).toBeTypeOf('function'));
  const shown = new Promise((resolve) => {
    new MutationObserver(() => box.querySelector('h1') && resolve(answer({}))).observe(box, {
      childList: true,
    });
  });
  leave();
  await shown;
  await new Promise((r) => setTimeout(r, 50));
  expect(saved).not.toHaveBeenCalled();
  root.unmount();
  box.remove();
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});
