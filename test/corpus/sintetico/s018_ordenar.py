# Ordenamiento

def burbujeo(nums):
    n = len(nums)
    for i in range(n - 1):
        for j in range(n - 1 - i):
            if nums[j] > nums[j + 1]:
                nums[j], nums[j + 1] = nums[j + 1], nums[j]

datos = [23, 81, 82, 39, 20, 37, 83, 91, 15, 61]
print(f"Antes: {datos}")
burbujeo(datos)
print(f"Después: {datos}")
