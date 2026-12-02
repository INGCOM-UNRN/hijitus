# Ejercicio 40: Máximo y mínimo de una lista

nums = [-5, 35, 17, -15, 13, 51]

def posicion_del_maximo(nums):
    pos = 0
    for i in range(1, len(nums)):
        if nums[i] > nums[pos]:
            pos = i
    return pos

p = posicion_del_maximo(nums)
print("El máximo es", nums[p], "y está en la posición", p)
