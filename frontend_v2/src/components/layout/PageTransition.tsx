import type { ReactNode } from 'react'
import { motion } from 'framer-motion'

/** 页面切换：上浮淡入 + 轻微模糊消散 */
export function PageTransition({ children, fill }: { children: ReactNode; fill?: boolean }) {
  return (
    <motion.main
      initial={{ opacity: 0, y: 14, filter: 'blur(8px)' }}
      animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
      exit={{ opacity: 0, y: -10, filter: 'blur(6px)' }}
      transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
      className={`mx-auto w-full max-w-[1920px] px-6 2xl:px-10 ${fill ? 'h-full pb-5 pt-5' : 'pb-12 pt-6'}`}
    >
      {children}
    </motion.main>
  )
}
