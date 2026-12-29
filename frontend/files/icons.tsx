function Icon({ size, stroke = 1.8, path }: { size: number; stroke?: number; path: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

export const PlusIcon = (props: { size: number; stroke?: number }) => <Icon {...props} path="M12 5v14M5 12h14" />;
export const FolderIcon = () => (
  <Icon size={14} path="M4 7.500A2 2 0 016 5.500h3.500l2 2.500H18a2 2 0 012 2v6.500a2 2 0 01-2 2H6a2 2 0 01-2-2z" />
);
export const DownIcon = () => <Icon size={14} path="M6 9l6 6 6-6" />;
export const RightIcon = () => <Icon size={14} path="M9 6l6 6-6 6" />;
export const LayerIcon = ({ path }: { path: string }) => <Icon size={14} path={path} />;
export const COMPONENT = "M12 4l8 8-8 8-8-8z";
export const ComponentIcon = () => <LayerIcon path={COMPONENT} />;
export const VariableIcon = () => <Icon size={14} path="M12 3.500l7.500 4.250v8.500L12 20.500l-7.500-4.250v-8.500z" />;
export const MoreIcon = () => <Icon size={18} stroke={3} path="M6 12h.01M12 12h.01M18 12h.01" />;
export const WarningIcon = () => <Icon size={18} path="M12 4.500L21 19.500H3zM12 10.500v4M12 17h.01" />;
export const BellIcon = () => <Icon size={18} path="M6 16.500V11a6 6 0 0112 0v5.500l1.500 1.500h-15zM10 21h4" />;
