// Documents panel on the borrower page: upload a PDF or CSV and download stored files (FR-DOC-01, FR-DOC-02).
import { useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import * as endpoints from '../../api/endpoints.js';
import { keys, useDocuments } from '../../hooks/queries.js';
import { useCursorPages } from '../../hooks/useCursorPages.js';
import { useAction } from '../../hooks/useAction.js';
import { useFailure } from '../../hooks/useFailure.js';
import { useCan } from '../../session.jsx';
import { Button, Badge } from '../../components/ui.jsx';
import { Input, FormError } from '../../components/fields.jsx';
import { PagedTable } from '../../components/lists.jsx';

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // the API's limit; it would read all of a larger file to refuse it

/** @param {{ id: string, originalFilename: string }} doc */
async function download(doc) {
  const res = await endpoints.documents.content(doc.id);
  const url = URL.createObjectURL(await res.blob());
  Object.assign(document.createElement('a'), { href: url, download: doc.originalFilename }).click();
  URL.revokeObjectURL(url);
}

/** @param {{ borrowerId: string }} p */
export function DocumentsPanel({ borrowerId }) {
  const can = useCan();
  const qc = useQueryClient();
  /** @type {import('react').RefObject<HTMLInputElement | null>} */
  const fileInput = useRef(null);
  const pages = useCursorPages();
  const docs = useDocuments(borrowerId, pages.cursor);
  const failure = useFailure();
  const fetchFile = useAction(download, { failure });
  const upload = useAction(
    async () => {
      const file = fileInput.current?.files?.[0];
      if (!file) throw new Error('Choose a PDF or CSV file to upload.');
      if (file.size > MAX_UPLOAD_BYTES) throw new Error('This file is larger than 20 MB.');
      const form = new FormData();
      form.append('file', file);
      await endpoints.borrowers.upload(borrowerId, form);
      // Another file may have been chosen meanwhile.
      if (fileInput.current?.files?.[0] === file) fileInput.current.value = '';
      await qc.invalidateQueries({ queryKey: keys.documents(borrowerId) });
    },
    { failure },
  );
  /** @type {import('../../components/ui.jsx').Column<import('../../api/endpoints.js').StoredDocument>[]} */
  const cols = [
    { key: 'originalFilename', label: 'File' },
    { key: 'status', label: 'Status', render: (d) => <Badge of="DocumentStatus" value={d.status} /> },
    { key: 'sizeBytes', label: 'Size (bytes)' },
    {
      key: 'dl',
      label: 'Download',
      render: (d) => (
        <Button variant="secondary" onClick={() => fetchFile.run(d)}>
          Download
        </Button>
      ),
    },
  ];
  return (
    <section aria-labelledby="docs-title" className="mt-8">
      <h2 id="docs-title" className="mb-2 text-lg font-semibold">
        Documents
      </h2>
      {can('documents:write') && (
        <div className="mb-4 flex flex-wrap items-end gap-2">
          <Input
            ref={fileInput}
            id="document-file"
            label="Statement (PDF or CSV, up to 20 MB)"
            type="file"
            accept=".pdf,.csv"
          />
          <Button disabled={upload.busy} onClick={() => upload.run()}>
            Upload
          </Button>
        </div>
      )}
      <FormError error={failure.error} />
      <PagedTable caption="Documents" columns={cols} result={docs} pages={pages} rowKey={(d) => d.id} />
    </section>
  );
}
