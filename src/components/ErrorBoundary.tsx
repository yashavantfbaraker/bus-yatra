import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || 'An unexpected error occurred.' };
  }

  componentDidCatch(error: Error) {
    console.error('UI ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F7F8FA] dark:bg-[#0B1218] p-6">
          <div className="max-w-md w-full rounded-xl border border-[#DCE3EA] dark:border-[#233342] bg-white dark:bg-[#111B24] p-6 space-y-4">
            <h1 className="text-lg font-semibold text-[#0F172A] dark:text-[#E8EFF5]">
              Something went wrong
            </h1>
            <p className="text-sm text-[#526171] dark:text-[#93A6B8] break-words">
              {this.state.message.slice(0, 260)}
            </p>
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-lg bg-[#0F3D5E] text-white text-sm font-medium hover:bg-[#0A2D47] transition-colors"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
