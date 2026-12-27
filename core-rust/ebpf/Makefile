# Build read-only Kaelox eBPF object (requires clang, llvm, libbpf-dev, bpftool)
CLANG ?= clang
ARCH := $(shell uname -m | sed 's/x86_64/x86/' | sed 's/aarch64/arm64/')

kaelox_monitor.bpf.o: kaelox_monitor.bpf.c
	$(CLANG) -O2 -g -target bpf -D__TARGET_ARCH_$(ARCH) -c $< -o $@

clean:
	rm -f kaelox_monitor.bpf.o
