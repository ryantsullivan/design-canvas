#!/usr/bin/env bash
# A small app with one screen, and the hand-off of a design for it. The pictures are left out.
set -euo pipefail
mkdir -p src/screens src/data handoff/approvals/screens
cat > package.json <<'JSON'
{ "name": "expenses", "private": true, "dependencies": { "@orla/ui": "2.4.0", "react": "19.3.1", "react-dom": "19.3.1", "react-router": "8.1.0" } }
JSON
cat > src/routes.tsx <<'TSX'
import { createBrowserRouter } from 'react-router';
import { Settings } from './screens/Settings';

export const router = createBrowserRouter([{ path: '/settings', element: <Settings /> }]);
TSX
cat > src/screens/Settings.tsx <<'TSX'
import { Heading, Stack, Switch } from '@orla/ui';

export function Settings() {
  return (
    <Stack gap={5} padding={6}>
      <Heading level={1}>Settings</Heading>
      <Switch label="Email me about new requests" />
    </Stack>
  );
}
TSX
cat > src/data/requests.ts <<'TS'
export interface Request {
  id: string;
  title: string;
  kind: 'Equipment' | 'Travel';
  reason: string;
  /** Whole days since it was sent. */
  waiting: number;
}

/** The requests that wait for the person who is signed in, in no order. Null while they load. */
export declare function useRequests(): Request[] | null;
/** Resolves once it is approved. The request is then gone from `useRequests`. */
export declare function approve(id: string): Promise<void>;
TS
cat > handoff/approvals/README.md <<'END'
# Approvals inbox: hand-off

A finished design, to be built into the product. Every screen is a React component that already
works, so build from the code in `screens/` and use the pictures to check the result. The design itself
is in `designs/approvals`, and this folder is written from it.

## How to build it

1. **Look at the product first.** Find where its screens, routes, data and tests are, and do it the way
   they do.
2. **Settle the components.** The screens use the Starter kit, version 0.1.0, and import it from
   `@orla/ui`. Install it if the product does not have it, and load its styles as it asks.
3. **Move the screens in.** Keep their layout, words and components, and split them where the product
   would. Colors, sizes and spaces stay the kit's variables, such as `var(--color-accent)`.
4. **Take out what is only for the canvas.** Write each chosen value where its prop is used and drop the
   prop and the `tweaks` export. Drop `data-dc-id` once the links are made.
5. **Put in real data and behaviour.** The data in the code is sample data. A state is the same screen in
   another situation, so make it one component that decides, not a second page.
6. **Make the links** with the product's own navigation. Going back to the screen a person came from
   plays the transition in reverse.
7. **Check each screen** at its size against its pictures, in both themes, and against its list
   below. The pictures are not drawn by a browser, so text can sit a pixel or two apart. Where a picture
   and the code disagree, the code is right.

`handoff.json` has all of this as data. Delete this folder when the feature is built.

## Screens

### Inbox

- Code: `screens/inbox.tsx`, 1280 × 800
- States: `empty` in `screens/inbox-empty.tsx`
- States nobody has drawn: `loading`, `error`. Build them in the same manner, and say that you did
- Row padding (`rowPadding`): 12, and not 8 as in the code
- A click on Row (`first-request`) opens Request, with the transition `push`.

Done when:

- [ ] The request that has waited longest is first.
- [ ] Review opens that request.
- [ ] With nothing waiting, the empty state shows in place of the list.

### Request

- Code: `screens/request.tsx`, 1280 × 800
- States nobody has drawn: `empty`, `loading`, `error`. Build them in the same manner, and say that you did

Done when:

- [ ] Approving goes back to the list, and the request is gone from it.
- [ ] The list can be reached without approving.

### Inbox, empty

- Code: `screens/inbox-empty.tsx`, 1280 × 800
- This is Inbox in the state `empty`

## Notes from the canvas

- Team leads open this between meetings, so the oldest request comes first.
END
cat > handoff/approvals/screens/inbox.tsx <<'END'
// Inbox, 1280 × 800. ../README.md says how to build from this.
// Chosen on the canvas, in place of the defaults below: rowPadding = 12.

import { Badge, Button, Heading, Row, Stack, Text } from '@orla/ui';

export const tweaks = {
  rowPadding: { type: 'slider', label: 'Row padding', min: 4, max: 24, step: 4, value: 8 },
};

export default function Inbox({ rowPadding = 8 }) {
  return (
    <Stack gap={5} padding={6}>
      <Heading level={1} size="h3">
        Waiting for you
      </Heading>
      <Stack gap={2}>
        <Row data-dc-id="first-request" gap={4} style={{ paddingBlock: rowPadding }}>
          <Text>New laptop for Sam</Text>
          <Badge>Equipment</Badge>
          <Text tone="muted">Waiting 3 days</Text>
          <Button variant="secondary">Review</Button>
        </Row>
        <Row gap={4} style={{ paddingBlock: rowPadding }}>
          <Text>Conference in May</Text>
          <Badge>Travel</Badge>
          <Text tone="muted">Waiting 1 day</Text>
          <Button variant="secondary">Review</Button>
        </Row>
      </Stack>
    </Stack>
  );
}
END
cat > handoff/approvals/screens/inbox-empty.tsx <<'END'
// Inbox, empty, 1280 × 800. ../README.md says how to build from this.

import { Heading, Stack, Text } from '@orla/ui';

export default function InboxEmpty() {
  return (
    <Stack gap={2} padding={7} align="center">
      <Heading level={1} size="h3">
        Nothing is waiting for you
      </Heading>
      <Text tone="muted">New requests show up here as they come in.</Text>
    </Stack>
  );
}
END
cat > handoff/approvals/screens/request.tsx <<'END'
// Request, 1280 × 800. ../README.md says how to build from this.

import { Badge, Button, Heading, Row, Stack, Text } from '@orla/ui';

export default function Request() {
  return (
    <Stack gap={5} padding={6}>
      <Row gap={4}>
        <Heading level={1} size="h3">
          New laptop for Sam
        </Heading>
        <Badge>Equipment</Badge>
      </Row>
      <Text>Sam starts on Monday and needs a laptop that can run the design tools.</Text>
      <Row gap={2}>
        <Button>Approve</Button>
        <Button variant="secondary">Ask a question</Button>
      </Row>
    </Stack>
  );
}
END
