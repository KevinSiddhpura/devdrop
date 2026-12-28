import { createDocx } from '@eigenpal/docx-editor-core/docx';
import { createEmptyDocument } from '@eigenpal/docx-editor-react';

export const newDocument = () => createDocx(createEmptyDocument());
