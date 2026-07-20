import { Component, type ErrorInfo, type ReactNode } from "react";

type FeatureErrorBoundaryProps = {
  children: ReactNode;
  feature: string;
  onRetry?: () => void;
};

type FeatureErrorBoundaryState = { error: Error | null };

export class FeatureErrorBoundary extends Component<FeatureErrorBoundaryProps, FeatureErrorBoundaryState> {
  state: FeatureErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): FeatureErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`Error al renderizar ${this.props.feature}`, error, info.componentStack);
  }

  private retry = () => {
    this.setState({ error: null });
    if (this.props.onRetry) this.props.onRetry();
    else window.location.reload();
  };

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <div className="feature-error-boundary" role="alert">
        <strong>No se pudo cargar {this.props.feature}.</strong>
        <span>El resto de CaptionFlow sigue disponible. Puedes volver a intentarlo.</span>
        <button className="secondary-button small-action-button" type="button" onClick={this.retry}>
          Reintentar
        </button>
      </div>
    );
  }
}
