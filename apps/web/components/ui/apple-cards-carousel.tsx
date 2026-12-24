"use client";
import React, {
  useEffect,
  useRef,
  useState,
  createContext,
  useContext,
} from "react";
import {
  IconArrowNarrowLeft,
  IconArrowNarrowRight,
  IconX,
} from "@tabler/icons-react";
import { cn } from "@/lib/utils";
import { AnimatePresence, motion } from "motion/react";
import { useOutsideClick } from "@/hooks/use-outside-click";

interface CarouselProps {
  items: React.ReactNode[];
  initialScroll?: number;
  still?: boolean;
}

export type AppleCardItem = {
  src: string;
  title: string;
  category: string;
  content: React.ReactNode;
};

export const CarouselContext = createContext<{
  onCardClose: (index: number) => void;
  currentIndex: number;
}>({
  onCardClose: () => {},
  currentIndex: 0,
});

export const Carousel = ({ items, initialScroll = 0, still = false }: CarouselProps) => {
  const carouselRef = React.useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = React.useState(false);
  const [canScrollRight, setCanScrollRight] = React.useState(true);
  const [currentIndex, setCurrentIndex] = useState(0);

  const checkScrollability = () => {
    if (carouselRef.current) {
      const { scrollLeft, scrollWidth, clientWidth } = carouselRef.current;
      setCanScrollLeft(scrollLeft > 0);
      setCanScrollRight(scrollLeft < scrollWidth - clientWidth);
    }
  };

  useEffect(() => {
    if (carouselRef.current) {
      carouselRef.current.scrollLeft = initialScroll;
      checkScrollability();
    }
  }, [initialScroll]);

  const scrollLeft = () => {
    if (carouselRef.current) {
      carouselRef.current.scrollBy({ left: -320, behavior: "smooth" });
    }
  };

  const scrollRight = () => {
    if (carouselRef.current) {
      carouselRef.current.scrollBy({ left: 320, behavior: "smooth" });
    }
  };

  const handleCardClose = (index: number) => {
    if (carouselRef.current) {
      const cardWidth = isMobile() ? 240 : 384;
      const gap = isMobile() ? 4 : 8;
      const scrollPosition = (cardWidth + gap) * (index + 1);
      carouselRef.current.scrollTo({
        left: scrollPosition,
        behavior: "smooth",
      });
      setCurrentIndex(index);
    }
  };

  const isMobile = () => {
    return typeof window !== "undefined" && window.innerWidth < 768;
  };

  return (
    <CarouselContext.Provider
      value={{ onCardClose: handleCardClose, currentIndex }}
    >
      <div className="relative w-full">
        {still ? (
          <div className="mx-auto max-w-7xl px-6 py-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {items.map((item, index) => (
              <div key={"card" + index} className="rounded-2xl">
                {item}
              </div>
            ))}
          </div>
        ) : (
          <>
            <div
              className="flex w-full overflow-x-scroll overscroll-x-auto scroll-smooth py-6 [scrollbar-width:none] md:py-12"
              ref={carouselRef}
              onScroll={checkScrollability}
            >
              <div
                className={cn(
                  "flex flex-row justify-start gap-4 pl-4",
                  "mx-auto max-w-7xl",
                )}
              >
                {items.map((item, index) => (
                  <motion.div
                    initial={{
                      opacity: 0,
                      y: 20,
                    }}
                    animate={{
                      opacity: 1,
                      y: 0,
                      transition: {
                        duration: 0.5,
                        delay: 0.15 * index,
                        ease: "easeOut",
                      },
                    }}
                    key={"card" + index}
                    className="rounded-2xl last:pr-[5%] md:last:pr-[33%]"
                  >
                    {item}
                  </motion.div>
                ))}
              </div>
            </div>
            <div className="mr-6 md:mr-10 flex justify-end gap-2">
              <button
                className="relative z-40 flex h-10 w-10 items-center justify-center rounded-full bg-muted/80 hover:bg-muted border border-border disabled:opacity-40 cursor-pointer transition-colors shadow-xs"
                onClick={scrollLeft}
                disabled={!canScrollLeft}
                aria-label="Scroll Left"
              >
                <IconArrowNarrowLeft className="h-5 w-5 text-foreground" />
              </button>
              <button
                className="relative z-40 flex h-10 w-10 items-center justify-center rounded-full bg-muted/80 hover:bg-muted border border-border disabled:opacity-40 cursor-pointer transition-colors shadow-xs"
                onClick={scrollRight}
                disabled={!canScrollRight}
                aria-label="Scroll Right"
              >
                <IconArrowNarrowRight className="h-5 w-5 text-foreground" />
              </button>
            </div>
          </>
        )}
      </div>
    </CarouselContext.Provider>
  );
};

export const Card = ({
  card,
  index,
  layout = false,
}: {
  card: AppleCardItem;
  index: number;
  layout?: boolean;
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const { onCardClose } = useContext(CarouselContext);

  const handleOpen = () => setOpen(true);

  const handleClose = () => {
    setOpen(false);
    onCardClose(index);
  };

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        onCardClose(index);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onCardClose, index]);

  useOutsideClick(containerRef, handleClose, open);

  return (
    <>
      <AnimatePresence>
        {open && (
          <div className="fixed inset-0 z-50 h-[100dvh] overflow-auto">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 h-full w-full bg-black/80 backdrop-blur-lg"
            />
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              ref={containerRef}
              layoutId={layout ? `card-${card.title}` : undefined}
              className="relative z-[60] mx-auto my-10 h-fit max-w-4xl rounded-2xl bg-card border border-border p-6 font-sans md:p-10 shadow-2xl"
            >
              <button
                className="sticky top-4 right-0 ml-auto flex h-9 w-9 items-center justify-center rounded-full bg-foreground text-background cursor-pointer shadow-md hover:opacity-90"
                onClick={handleClose}
                aria-label="Close modal"
              >
                <IconX className="h-5 w-5" />
              </button>
              <motion.p
                layoutId={layout ? `category-${card.title}` : undefined}
                className="text-xs font-mono font-bold uppercase tracking-wider text-primary"
              >
                {card.category}
              </motion.p>
              <motion.p
                layoutId={layout ? `title-${card.title}` : undefined}
                className="mt-3 text-2xl font-extrabold text-foreground md:text-4xl"
              >
                {card.title}
              </motion.p>
              <div className="py-6">{card.content}</div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      <motion.button
        layoutId={layout ? `card-${card.title}` : undefined}
        onClick={handleOpen}
        className="relative z-10 flex h-80 w-full flex-col items-start justify-start overflow-hidden rounded-2xl bg-muted md:h-[24rem] text-left cursor-pointer group shadow-sm hover:border-primary/40 transition-colors border border-border/80"
      >
        <div className="pointer-events-none absolute inset-0 z-20 bg-gradient-to-t from-black/80 via-black/30 to-black/60" />
        <div className="relative z-30 p-6 flex flex-col justify-between h-full w-full">
          <div>
            <motion.p
              layoutId={layout ? `category-${card.category}` : undefined}
              className="text-left font-mono text-xs font-bold uppercase tracking-wider text-primary-foreground/90 bg-primary/40 backdrop-blur-xs px-2.5 py-1 rounded-md w-fit border border-white/10"
            >
              {card.category}
            </motion.p>
            <motion.p
              layoutId={layout ? `title-${card.title}` : undefined}
              className="mt-3 max-w-xs text-left font-sans text-xl font-extrabold [text-wrap:balance] text-white md:text-2xl leading-snug drop-shadow-xs"
            >
              {card.title}
            </motion.p>
          </div>
          <span className="text-xs font-bold text-white/85 flex items-center gap-1 group-hover:text-white transition-colors">
            View Details →
          </span>
        </div>
        <BlurImage
          src={card.src}
          alt={card.title}
          className="absolute inset-0 z-10 object-cover"
        />
      </motion.button>
    </>
  );
};

export const BlurImage = ({
  height,
  width,
  src,
  className,
  alt,
  ...rest
}: React.ImgHTMLAttributes<HTMLImageElement>) => {
  const [isLoading, setLoading] = useState(true);
  return (
    <img
      className={cn(
        "h-full w-full transition duration-300",
        isLoading ? "blur-sm" : "blur-0",
        className,
      )}
      onLoad={() => setLoading(false)}
      src={src as string}
      width={width}
      height={height}
      loading="lazy"
      decoding="async"
      alt={alt || "Illustration"}
      {...rest}
    />
  );
};
