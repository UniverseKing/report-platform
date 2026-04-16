export {};

declare global {
  interface OnlyOfficeConnector {
    executeMethod?: (method: string, args: unknown[]) => void;
  }

  interface OnlyOfficeEditorInstance {
    createConnector?: () => OnlyOfficeConnector;
  }

  interface OnlyOfficeDocsAPI {
    DocEditor: new (containerId: string, config: unknown) => OnlyOfficeEditorInstance;
  }

  interface Window {
    DocsAPI: OnlyOfficeDocsAPI;
  }
}
