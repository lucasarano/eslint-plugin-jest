import {
  AST_NODE_TYPES,
  type TSESLint,
  type TSESTree,
} from '@typescript-eslint/utils';
import {
  createRule,
  findTopMostCallExpression,
  getAccessorValue,
  isIdentifier,
  isSupportedAccessor,
  parseJestFnCall,
} from './utils';

const toThrowMatchers = [
  'toThrow',
  'toThrowError',
  'toThrowErrorMatchingSnapshot',
  'toThrowErrorMatchingInlineSnapshot',
];

const baseRule = (() => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const TSESLintPlugin = require('@typescript-eslint/eslint-plugin');

    return TSESLintPlugin.rules['unbound-method'] as TSESLint.RuleModule<
      MessageIds,
      Options
    >;
  } catch (e: unknown) {
    const error = e as { code: string };

    if (error.code === 'MODULE_NOT_FOUND') {
      return null;
    }

    throw error;
  }
})();

interface Config {
  ignoreStatic: boolean;
}

export type Options = [Config];

export type MessageIds = 'unbound' | 'unboundWithoutThisAnnotation';

const DEFAULT_MESSAGE = 'This rule requires `@typescript-eslint/eslint-plugin`';

export default createRule<Options, MessageIds>({
  defaultOptions: [{ ignoreStatic: false }],
  ...baseRule,
  name: __filename,
  meta: {
    messages: {
      unbound: DEFAULT_MESSAGE,
      unboundWithoutThisAnnotation: DEFAULT_MESSAGE,
    },
    schema: [],
    type: 'problem',
    ...baseRule?.meta,
    docs: {
      description:
        'Enforce unbound methods are called with their expected scope',
      ...baseRule?.meta.docs,
    },
  },
  create(context) {
    const baseSelectors = baseRule?.create(context);

    if (!baseSelectors) {
      return {};
    }

    /**
     * Checks if a MemberExpression is an argument to a `jest.mocked()` call.
     * This handles cases like `jest.mocked(service.method)` where `service.method`
     * should not be flagged as an unbound method.
     */
    const isArgumentToJestMocked = (node: TSESTree.Node): boolean => {
      // Check if the immediate parent is a CallExpression
      if (node.type !== AST_NODE_TYPES.CallExpression) {
        return false;
      }

      return (
        node.callee.type === AST_NODE_TYPES.MemberExpression &&
        isSupportedAccessor(node.callee.object, 'jest') &&
        isSupportedAccessor(node.callee.property, 'mocked')
      );
    };

    return {
      ...baseSelectors,
      MemberExpression(node: TSESTree.MemberExpression): void {
        let { parent } = node;

        // optional chains and type casts don't change the value at runtime,
        // so we want to check whatever is using them
        while (
          parent.type === AST_NODE_TYPES.ChainExpression ||
          parent.type === AST_NODE_TYPES.TSAsExpression ||
          parent.type === AST_NODE_TYPES.TSNonNullExpression ||
          parent.type === AST_NODE_TYPES.TSSatisfiesExpression ||
          parent.type === AST_NODE_TYPES.TSTypeAssertion
        ) {
          parent = parent.parent;
        }

        if (isArgumentToJestMocked(parent)) {
          return;
        }

        if (parent.type === AST_NODE_TYPES.CallExpression) {
          const jestFnCall = parseJestFnCall(
            findTopMostCallExpression(parent),
            context,
          );

          if (
            jestFnCall?.type === 'jest' &&
            jestFnCall.members.length >= 1 &&
            isIdentifier(jestFnCall.members[0], 'mocked')
          ) {
            return;
          }

          if (jestFnCall?.type === 'expect') {
            const { matcher } = jestFnCall;

            if (!toThrowMatchers.includes(getAccessorValue(matcher))) {
              return;
            }
          }
        }

        baseSelectors.MemberExpression?.(node);
      },
    };
  },
});
