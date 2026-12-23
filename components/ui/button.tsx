import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const buttonVariants = cva(
  'inline-flex items-center justify-center rounded-3xl text-sm font-semibold transition-all focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default:
          'bg-primary hover:bg-primary-hover text-white shadow-lg hover:shadow-xl focus-visible:ring-primary',
        destructive: 'bg-error text-white hover:bg-red-700 focus-visible:ring-error',
        outline:
          'border-2 border-border dark:border-gray-600 bg-transparent text-gray-900 dark:text-white hover:bg-surface-muted dark:hover:bg-gray-800 focus-visible:ring-primary',
        secondary:
          'bg-gray-200 dark:bg-gray-700 text-gray-900 dark:text-white hover:bg-gray-300 dark:hover:bg-gray-600',
        ghost: 'hover:bg-gray-100 dark:hover:bg-gray-800',
        link: 'text-primary underline-offset-4 hover:underline hover:text-primary-hover',
      },
      size: {
        default: 'min-h-11 px-5 py-2.5 sm:px-6',
        sm: 'min-h-10 px-4 py-2 sm:min-h-9',
        lg: 'min-h-12 px-8 py-3',
        icon: 'h-10 w-10',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean
  /** Mensaje de ayuda al pasar el mouse (tooltip nativo). Mejora la usabilidad. */
  title?: string
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => {
    return <button className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />
  }
)
Button.displayName = 'Button'

export { Button, buttonVariants }
