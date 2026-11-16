import { cn } from 'cn';
import { Link, type LinkProps } from 'react-router';

/**
 * A link inside running text. It is underlined as well as coloured: colour alone must never
 * be the only thing that sets something apart (section 10.1).
 */
function TextLink({ className, ...props }: LinkProps) {
  return (
    <Link
      className={cn(
        'rounded-sm text-primary underline underline-offset-4 hover:text-primary-hover',
        className,
      )}
      {...props}
    />
  );
}

export { TextLink };
