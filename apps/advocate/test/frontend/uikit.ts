// Test support for render-level tests of the UI Kit frontends (src/frontend/*.jsx).
// In @forge/react every UI Kit component is a host string ('Button', 'Text', ...); only ForgeReconciler talks to
// Forge. The mock keeps the strings and makes render() a no-op, so react-test-renderer (a dependency of
// @forge/react 12.6.0, pinned in package-lock.json) can render the real component tree in Node.
import { createRequire } from 'node:module';

/** Every UI Kit component the frontends import. A name missing here renders as undefined and the test fails loudly. */
const COMPONENTS = [
  'Badge', 'Box', 'Button', 'ButtonGroup', 'Checkbox', 'Code', 'DatePicker', 'DynamicTable', 'EmptyState', 'ErrorMessage', 'Heading',
  'Inline', 'Label', 'Link', 'List', 'ListItem', 'Lozenge', 'Modal', 'ModalBody', 'ModalFooter', 'ModalHeader', 'ModalTitle',
  'ModalTransition', 'ProgressBar', 'SectionMessage', 'Select', 'Spinner', 'Stack', 'Tab', 'TabList', 'TabPanel', 'Tabs', 'Text',
  'TextArea', 'Textfield', 'Toggle', 'Tooltip', 'User',
] as const;

export function forgeReactMock(): Record<string, unknown> {
  const mod: Record<string, unknown> = Object.fromEntries(COMPONENTS.map((c) => [c, c]));
  mod.xcss = (style: Record<string, unknown>) => style;
  mod.default = { render: () => undefined };
  return mod;
}

// A test instance or a React element: both are walked the same way by `texts`.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Node = any;

interface TestRenderer {
  create(el: unknown): { root: Node; unmount(): void };
  act(fn: () => Promise<void> | void): Promise<void>;
}

export function renderer(): TestRenderer {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  return createRequire(import.meta.url)('react-test-renderer') as TestRenderer;
}

/** Every text leaf under a rendered node (or a React element passed as a prop, such as EmptyState's primaryAction). */
export function texts(node: Node): string[] {
  if (node === null || node === undefined || typeof node === 'boolean') return [];
  if (typeof node === 'string' || typeof node === 'number') return [String(node)];
  if (Array.isArray(node)) return node.flatMap(texts);
  if (Array.isArray(node.children)) return node.children.flatMap(texts);
  if (node.props) return texts(node.props.children);
  return [];
}

/** The text of each UI Kit Text node, joined: one entry per sentence as the reader sees it. */
export function lines(root: Node): string[] {
  return root.findAll((n: Node) => n.type === 'Text').map((n: Node) => texts(n).join(''));
}

/** The first host (UI Kit) node at or under a test instance, skipping the app's own function components. */
export function firstHost(node: Node): Node {
  let n = node;
  while (n && typeof n.type !== 'string') n = n.children[0];
  return n;
}
