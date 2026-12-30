import { motion } from 'motion/react';

export default function Entrance() {
  return (
    <motion.div
      initial={{ opacity: 0, x: -200 }}
      animate={{ opacity: 1, x: 40 }}
      transition={{ duration: 0.4 }}
      style={{ width: 120, height: 120, background: 'var(--color-accent)' }}
    />
  );
}
