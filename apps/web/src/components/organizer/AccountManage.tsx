'use client';

import type { ComponentProps } from 'react';
import { ManageCollection } from './ManageCollection';
import { useCollectionActions } from './useCollectionActions';

/** The manage card of a real account collection. */
export function AccountManage({
  collectionId,
  ...rest
}: { collectionId: string } & Omit<ComponentProps<typeof ManageCollection>, 'actions'>) {
  return <ManageCollection {...rest} actions={useCollectionActions(collectionId)} />;
}
