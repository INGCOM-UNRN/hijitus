x = y = z = w = 1
a = 1 if x else 2
b = (1 if x else 2) if y else 3
c = 1 if x else 2 if y else 3
d = (lambda: 1) if x else 2
e = x or y if z else w
f = (x if y else z) or w
g = -(a if b else c)
print(1 if x else 2, "sí" if y else "no")
h = [x if y else z, 0]
k = (x if y else z) + 1
